export { ratingRoutes, setRatingSchema, type RatingRoutesOptions } from "./routes.js";
export {
  canRateTitle,
  getUserRatings,
  RATING_MAX_STARS,
  RATING_MIN_STARS,
  starsByTitle,
  toRatingDto,
  USER_RATINGS_LIMIT,
  type RatedTitleDto,
  type RatingDto,
  type UserRatings,
} from "./service.js";
