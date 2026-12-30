import * as blob from '@vercel/blob';
import {make} from './handlers.js';
export const h = make({blob, gradio: () => import('@gradio/client')});
