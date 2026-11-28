import dotenv from "dotenv";

dotenv.config();

const config = {
    port: process.env.PORT || 3000,
    NODE_ENV: process.env.NODE_ENV || "development",
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY || "",
    OPENROUTER_BASE_URL: process.env.OPENROUTER_BASE_URL || "https://openrouter.ai/api/v1",
    OPENROUTER_HTTP_REFERER: process.env.OPENROUTER_HTTP_REFERER || "https://modelcompare.furqankhan.dev",
    OPENROUTER_APP_TITLE: process.env.OPENROUTER_APP_TITLE || "ModelCompare",
    GOOGLE_API_KEY: process.env.GOOGLE_API_KEY || "",
    MISTRALAI_API_KEY: process.env.MISTRALAI_API_KEY || "",
    COHERE_API_KEY: process.env.COHERE_API_KEY || "",
    GROQ_API_KEY: process.env.GROQ_API_KEY || "",
    MONGODB_URI: process.env.MONGODB_URI || "",
    MONGODB_DB: process.env.MONGODB_DB || "modelcompare",
}

/**
 * Mock providers are a test hook only. They are refused in production so a
 * stray environment variable cannot turn the public arena into canned answers.
 */
export const isMockMode = () =>
    process.env.ARENA_MOCK === "1" && config.NODE_ENV !== "production"

export default config;
