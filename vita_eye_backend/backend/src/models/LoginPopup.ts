import { CreationOptional, DataTypes, InferAttributes, InferCreationAttributes, Model } from 'sequelize';
import { sequelize } from '../config/database';
import type { PopupDesign } from '../validators/loginPopup.validators';

/** A popup the platform admin shows to client users after they sign in. Stored in the primary database. */
export class LoginPopup extends Model<InferAttributes<LoginPopup>, InferCreationAttributes<LoginPopup>> {
  declare id: CreationOptional<number>;
  declare title: string;
  declare message: string | null;
  declare template: string;
  declare design: PopupDesign;
  /** Data URL of a small picture. Left out of normal reads because of its size. */
  declare image: CreationOptional<string | null>;
  declare buttonLabel: string | null;
  declare buttonUrl: string | null;
  /** null = every organization. */
  declare organizationIds: string[] | null;
  declare frequency: 'once' | 'every_login';
  /** Most times a day for "every_login" messages. null = no limit. */
  declare timesPerDay: number | null;
  declare isActive: boolean;
  /** Raised to show the message again to people who already closed it. */
  declare version: CreationOptional<number>;
  declare startsAt: Date | null;
  declare endsAt: Date | null;
  declare createdBy: CreationOptional<string | null>;
  declare createdAt: CreationOptional<Date>;
  declare updatedAt: CreationOptional<Date>;
}

LoginPopup.init(
  {
    id: { type: DataTypes.INTEGER.UNSIGNED, primaryKey: true, autoIncrement: true },
    title: { type: DataTypes.STRING(120), allowNull: false },
    message: { type: DataTypes.TEXT, allowNull: true },
    template: { type: DataTypes.STRING(32), allowNull: false },
    design: { type: DataTypes.JSON, allowNull: false },
    image: { type: DataTypes.TEXT('medium'), allowNull: true },
    buttonLabel: { type: DataTypes.STRING(40), allowNull: true },
    buttonUrl: { type: DataTypes.STRING(500), allowNull: true },
    organizationIds: { type: DataTypes.JSON, allowNull: true },
    frequency: { type: DataTypes.ENUM('once', 'every_login'), allowNull: false, defaultValue: 'once' },
    timesPerDay: { type: DataTypes.TINYINT.UNSIGNED, allowNull: true },
    isActive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    version: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, defaultValue: 1 },
    startsAt: { type: DataTypes.DATE(3), allowNull: true },
    endsAt: { type: DataTypes.DATE(3), allowNull: true },
    createdBy: { type: DataTypes.UUID, allowNull: true },
    createdAt: DataTypes.DATE(3),
    updatedAt: DataTypes.DATE(3),
  },
  { sequelize, tableName: 'login_popups' },
);
