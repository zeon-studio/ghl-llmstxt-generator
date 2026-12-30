import { Pool } from "pg";
import { withVerifiedSsl } from "./connection-url";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn(
    "DATABASE_URL is not set. Please set it to your Postgres connection string.",
  );
}

export const db = new Pool({
  connectionString: connectionString && withVerifiedSsl(connectionString),
});
