import type { PrismaClient } from "@myseries/db";
import type { FastifyPluginAsync } from "fastify";
import { z } from "zod";
import { getAuthUser } from "../auth/plugin.js";
import { publicUserSelect } from "../auth/session.js";
import { ApiError, rateLimitedError } from "../http/errors.js";
import { AVATAR_MAX_BYTES, avatarPath, detectAvatarType } from "./image.js";

export interface AvatarRoutesOptions {
  prisma: PrismaClient;
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

/** Base64 eines Bildes bis AVATAR_MAX_BYTES (4 Zeichen pro 3 Bytes, plus Polsterung). */
const BASE64_MAX_LENGTH = Math.ceil(AVATAR_MAX_BYTES / 3) * 4;

export const uploadAvatarSchema = z.strictObject({
  image: z
    .string()
    .max(BASE64_MAX_LENGTH, "Das Bild darf höchstens 1 MB gross sein.")
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, "Das Bild muss Base64-kodiert sein."),
});

const avatarParams = z.object({ userId: z.string().min(1).max(64) });

function invalidImage(): ApiError {
  return new ApiError(
    400,
    "INVALID_IMAGE",
    "Das Bild muss eine PNG-, JPEG- oder WebP-Datei von höchstens 1 MB sein.",
  );
}

/**
 * Profilbild: PUT/DELETE /me/avatar (eigenes Bild) und GET /avatars/:userId (Auslieferung).
 *
 * Der Upload kommt als JSON mit Base64 (der CSRF-Schutz lässt nur application/json zu). Das Bild
 * wird im Browser bereits verkleinert; die API prüft nur Grösse und Format und setzt `avatarUrl`
 * auf den versionierten Pfad, damit alle bestehenden Stellen das neue Bild ohne Änderung zeigen.
 */
export const avatarRoutes: FastifyPluginAsync<AvatarRoutesOptions> = async (app, options) => {
  const { prisma } = options;
  const errorResponseBuilder = () => rateLimitedError();

  app.put(
    "/me/avatar",
    {
      bodyLimit: BASE64_MAX_LENGTH + 1024,
      config: { rateLimit: { max: 30, timeWindow: FIFTEEN_MINUTES, errorResponseBuilder } },
      preHandler: app.requireAuth,
    },
    async (request) => {
      const current = getAuthUser(request);
      const parsed = uploadAvatarSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        throw invalidImage();
      }
      const data = Buffer.from(parsed.data.image, "base64");
      const contentType = detectAvatarType(data);
      if (data.length === 0 || data.length > AVATAR_MAX_BYTES || contentType === null) {
        throw invalidImage();
      }

      const user = await prisma.$transaction(async (tx) => {
        const avatar = await tx.userAvatar.upsert({
          where: { userId: current.id },
          create: { userId: current.id, contentType, data },
          update: { contentType, data },
          select: { updatedAt: true },
        });
        return tx.user.update({
          where: { id: current.id },
          data: { avatarUrl: avatarPath(current.id, avatar.updatedAt) },
          select: publicUserSelect,
        });
      });
      return { user };
    },
  );

  app.delete("/me/avatar", { preHandler: app.requireAuth }, async (request) => {
    const current = getAuthUser(request);
    const [, user] = await prisma.$transaction([
      prisma.userAvatar.deleteMany({ where: { userId: current.id } }),
      prisma.user.update({
        where: { id: current.id },
        data: { avatarUrl: null },
        select: publicUserSelect,
      }),
    ]);
    return { user };
  });

  // Öffentlich wie bisher die Avatar-URL (sie erscheint auch in der Benutzersuche); die IDs sind
  // nicht erratbar. Der Browser cacht pro Version, ein neues Bild bekommt eine neue URL.
  app.get("/avatars/:userId", async (request, reply) => {
    const params = avatarParams.safeParse(request.params);
    const avatar = params.success
      ? await prisma.userAvatar.findUnique({
          where: { userId: params.data.userId },
          select: { contentType: true, data: true },
        })
      : null;
    if (!avatar) {
      throw new ApiError(404, "NOT_FOUND", "Nicht gefunden.");
    }
    return reply
      .header("content-type", avatar.contentType)
      .header("cache-control", "private, max-age=31536000, immutable")
      .header("x-content-type-options", "nosniff")
      .header("content-security-policy", "default-src 'none'; sandbox")
      .header("cross-origin-resource-policy", "same-site")
      .send(Buffer.from(avatar.data));
  });
};
