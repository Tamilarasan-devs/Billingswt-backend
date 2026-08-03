import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import errorHandler from './middlewares/errorHandler.js';
import { successResponse } from './utils/apiResponse.js';
import authRoutes from './routes/authRoutes.js';
import dashboardRoutes from './routes/dashboardRoutes.js';
import productRoutes from './routes/productRoutes.js';
import billingRoutes from './routes/billingRoutes.js';
import businessRoutes from './routes/businessRoutes.js';
import licenseRoutes from './routes/licenseRoutes.js';

const app = express();

// Security Middlewares
app.use(helmet());
app.use(cors());

// Body Parser
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Logger
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/products', productRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/business', businessRoutes);
app.use('/api/licenses', licenseRoutes);

// Health check route
app.get('/api/health', (req, res) => {
  return successResponse(res, 200, 'Server is healthy');
});

// Global Error Handler
app.use(errorHandler);

export default app;
