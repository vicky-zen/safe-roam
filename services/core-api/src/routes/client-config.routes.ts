import { Router, type IRouter } from 'express';
import { getClientConfig } from '../controllers/client-config.controller.js';

const router: IRouter = Router();

router.get('/client', getClientConfig);

export default router;
