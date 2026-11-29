# Connecting the AI Console to a real AI model

By default the AI Console uses its built-in engine (`js/console.js`): it answers from the live data on the page, with no API key needed.

To use a real AI model as well, you need a small backend. The API key must stay secret, and anything in a GitHub Pages site is public.

1. Create a free [Supabase](https://supabase.com) project (or use the one behind a Lovable app).
2. Create an Edge Function called `ai-console` and paste in `ai-console/index.ts`.
3. Add the secret `ANTHROPIC_API_KEY` (from console.anthropic.com) to the project.
4. Deploy it, and copy its URL (it looks like `https://<project>.supabase.co/functions/v1/ai-console`).
5. Put that URL in `AI_ENDPOINT` in `js/config.js` and commit.

The site then sends each question with a short summary of the live data. If the backend is down, the console falls back to the built-in engine automatically.

Add your own domain to `ALLOWED_ORIGINS` in `index.ts` if the site moves. Set a monthly spend limit on your Anthropic account, because a public site can get a lot of questions.
