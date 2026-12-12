import 'dotenv/config';
import app from './app.js';
import { connectDB } from './config/database.js';
import { initializeSystem } from './utils/initSystem.js';
import { validateStartup } from './config/production.js';

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    validateStartup();
    await connectDB();
    
    // Only accept traffic after migrations and administrator checks succeed.
    await initializeSystem();

    app.listen(PORT, () => {
      console.log(`Server is running in ${process.env.NODE_ENV} mode on port ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error.message);
    process.exit(1);
  }
};

startServer();
