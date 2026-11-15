import Stripe from "stripe";

/**
 * Single Stripe client. When STRIPE_SECRET_KEY is not configured the client is
 * null so the app still boots and plan CRUD keeps working from the DB — only
 * the live checkout / portal flows require keys.
 */
const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: "2024-06-20" })
  : null;

export const isStripeConfigured = () => Boolean(stripe);

export default stripe;
