import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import apiRoutes from './routes/api.js';
import agentsRoutes from './routes/agents.js';
import scoresRoutes from '../scores.js';
import cassieRoutes from './routes/cassie.js';
import krossenRoutes from './routes/krossen.js';
import wowRoutes from './routes/wow.js';
import aktierRoutes, { startaFacit } from './routes/aktier.js';
import jobbRoutes from './routes/jobb.js';
import { startaVeckan } from './aktier/veckan.js';
import errorHandler from './middleware/errorHandler.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;
const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

// Middleware
app.use(cors({
  origin: FRONTEND_URL,
  credentials: true
}));
app.use(express.json());

// Routes
app.use('/api', apiRoutes);
app.use('/api/agents', agentsRoutes);
app.use('/api/scores', scoresRoutes);
app.use('/api/cassie', cassieRoutes);
app.use('/api/krossen', krossenRoutes);
app.use('/api/wow', wowRoutes);
app.use('/api/aktier', aktierRoutes);
app.use('/api/jobb', jobbRoutes);

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handling middleware (must be last)
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`🚀 Backend server running on http://localhost:${PORT}`);
  console.log(`📡 Accepting requests from: ${FRONTEND_URL}`);
  startaFacit();
  startaVeckan();
});
