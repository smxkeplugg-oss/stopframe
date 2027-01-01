// Cloudflare Pages Functions entry point.
// Every /api/* request goes to the same handler that runs in the stopframe-api Worker.
import worker from '../../worker/worker.js';

export const onRequest = ({ request, env }) => worker.fetch(request, env);
