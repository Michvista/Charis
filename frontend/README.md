# Charis frontend

Next.js 15 (App Router), React 19 and Tailwind CSS v4. Setup is in the [main README](../README.md).

```bash
npm install
npm run dev      # http://localhost:3000
npm run build
```

`/api/*` is forwarded to Django and `/styling-api/*` to the styling service (see `next.config.ts`). Set `NEXT_PUBLIC_BACKEND_URL` and `NEXT_PUBLIC_STYLING_URL` when they don't run on ports 8000 and 3300.
