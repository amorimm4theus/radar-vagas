// Worker MSW para rodar o web sem servidor (modo dev).
import { setupWorker } from "msw/browser";
import { createHandlers } from "./handlers";

export const worker = setupWorker(...createHandlers());
