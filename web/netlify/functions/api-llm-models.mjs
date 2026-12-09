// Netlify Function: GET /api/llm/models (the model list the runtime's settings panel reads).

import { listModels } from "../../wrapper/llm.mjs";

export default async () => listModels(process.env);

export const config = { path: "/api/llm/models" };
