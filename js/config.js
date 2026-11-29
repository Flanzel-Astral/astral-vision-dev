// Site settings. Edit these, commit, and the site updates.
export const CONFIG = {
  // Free key from https://api.nasa.gov (takes a minute). DEMO_KEY works but is
  // limited to ~30 requests per hour per visitor.
  NASA_API_KEY: 'DEMO_KEY',

  // Optional: URL of a backend that connects the AI Console to a real AI model
  // (see backend/README.md). Leave empty to use the built-in live-data engine.
  AI_ENDPOINT: '',

  // Shown in the Partner Program section. Leave empty to hide the email line.
  CONTACT_EMAIL: '',

  // Cached data older than this is replaced by a live fetch from the source.
  MAX_CACHE_AGE_HOURS: { tle: 24, neo: 24 },
};
