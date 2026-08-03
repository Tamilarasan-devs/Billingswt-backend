import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const License = sequelize.define('License', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  key: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true,
  },
  plan: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'BASIC',
    validate: {
      isIn: [['BASIC', 'PRO', 'ENTERPRISE']]
    }
  },
  durationDays: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 365,
  },
  status: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'UNUSED',
    validate: {
      isIn: [['UNUSED', 'ACTIVE', 'EXPIRED', 'DISABLED']]
    }
  },
  activatedAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  expiresAt: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  assignedUserId: {
    type: DataTypes.UUID,
    allowNull: true,
  }
}, {
  timestamps: true,
  tableName: 'licenses',
});

export default License;
