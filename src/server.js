import 'dotenv/config';
import app from './app.js';
import { connectDB } from './config/database.js';
import { initializeSystem } from './utils/initSystem.js';
import { sequelize } from './models/index.js';

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    // Connect to database
    await connectDB();
    
    // Perform system initialization (alter DB schema, seed super admin, assign legacy licenses)
    await initializeSystem();

    app.listen(PORT, () => {
      console.log(`Server is running in ${process.env.NODE_ENV} mode on port ${PORT}`);
    });
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
};

startServer();
