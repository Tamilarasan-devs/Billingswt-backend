import { DataTypes } from 'sequelize';
import { sequelize } from '../config/database.js';

const CreditNoteSequence = sequelize.define('CreditNoteSequence', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true,
  },
  userId: {
    type: DataTypes.UUID,
    allowNull: false,
  },
  prefix: {
    type: DataTypes.STRING,
    allowNull: false,
    defaultValue: 'CN',
  },
  lastNumber: {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
  }
}, {
  timestamps: true,
  tableName: 'credit_note_sequences',
  indexes: [
    {
      unique: true,
      fields: ['userId', 'prefix']
    }
  ]
});

export default CreditNoteSequence;
