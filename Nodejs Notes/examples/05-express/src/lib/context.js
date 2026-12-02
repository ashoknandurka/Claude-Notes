// file: src/lib/context.js
import { AsyncLocalStorage } from 'node:async_hooks';

// Per-request data available anywhere, see chapter 4.14.
export const requestContext = new AsyncLocalStorage();
export const currentRequestId = () => requestContext.getStore()?.requestId;
