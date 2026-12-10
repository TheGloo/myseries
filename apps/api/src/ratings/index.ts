export { ratingRoutes, setRatingSchema, type RatingRoutesOptions } from "./routes.js";
export {
  canRateTitle,
  getUserRatings,
  RATING_MAX_SCORE,
  RATING_MIN_SCORE,
  scoresByTitle,
  toRatingDto,
  USER_RATINGS_LIMIT,
  type RatedTitleDto,
  type RatingDto,
  type UserRatings,
} from "./service.js";
