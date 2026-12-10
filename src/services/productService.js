import { Product } from '../models/index.js';
import { Op } from 'sequelize';

const normalizeNullableText = (val) => {
  if (val === undefined || val === null) return null;
  const trimmed = String(val).trim();
  return trimmed === '' ? null : trimmed;
};

class ProductService {
  async getAllProducts(userId, page = 1, limit = 10, search = '', category = '', lowStockOnly = false) {
    const offset = (page - 1) * limit;
    
    const conditions = [{ userId }];

    if (search && search.trim()) {
      const q = `%${search.trim()}%`;
      conditions.push({
        [Op.or]: [
          { productName: { [Op.iLike]: q } },
          { productCode: { [Op.iLike]: q } },
          { sku: { [Op.iLike]: q } },
          { barcode: { [Op.iLike]: q } },
          { batchNumber: { [Op.iLike]: q } }
        ]
      });
    }

    if (category && category.trim()) {
      conditions.push({ category: category.trim() });
    }

    if (lowStockOnly) {
      conditions.push({
        [Op.and]: [
          { stockQuantity: { [Op.lte]: sequelize.col('minimumStockLevel') } }
        ]
      });
    }

    const whereClause = {
      [Op.and]: conditions
    };

    const { count, rows } = await Product.findAndCountAll({
      where: whereClause,
      limit: Number(limit),
      offset: Number(offset),
      order: [['createdAt', 'DESC']]
    });

    return {
      products: rows,
      total: count,
      page: Number(page),
      totalPages: Math.ceil(count / limit)
    };
  }

  async getProductById(userId, id) {
    const product = await Product.findOne({ where: { id, userId } });
    if (!product) {
      const error = new Error('Product not found');
      error.statusCode = 404;
      throw error;
    }
    return product;
  }

  async getProductByBarcode(userId, barcode) {
    if (!barcode || !barcode.trim()) {
      const error = new Error('Barcode is required');
      error.statusCode = 400;
      throw error;
    }
    const cleanBarcode = barcode.trim();
    const product = await Product.findOne({
      where: {
        userId,
        [Op.or]: [
          { barcode: cleanBarcode },
          { productCode: cleanBarcode },
          { sku: cleanBarcode }
        ]
      }
    });

    if (!product) {
      const error = new Error(`No product found matching barcode "${cleanBarcode}"`);
      error.statusCode = 404;
      throw error;
    }

    return product;
  }

  async createProduct(userId, data) {
    const { productCode, barcode } = data;

    // Check duplicate product code
    const existingCode = await Product.findOne({ where: { productCode, userId } });
    if (existingCode) {
      const error = new Error(`Product code "${productCode}" already exists`);
      error.statusCode = 400;
      throw error;
    }

    // Check duplicate barcode if specified
    if (barcode && barcode.trim()) {
      const cleanBarcode = barcode.trim();
      const existingBarcode = await Product.findOne({ where: { barcode: cleanBarcode, userId } });
      if (existingBarcode) {
        const error = new Error(`Barcode "${cleanBarcode}" is already assigned to "${existingBarcode.productName}"`);
        error.statusCode = 400;
        throw error;
      }
    }

    const sku = (data.sku && data.sku.trim()) ? data.sku.trim() : productCode;
    const purchasePrice = parseFloat(data.purchasePrice || 0);
    const sellingPrice = data.sellingPrice !== undefined ? parseFloat(data.sellingPrice) : parseFloat(data.price || 0);
    const averageCost = data.averageCost !== undefined ? parseFloat(data.averageCost) : purchasePrice;
    const minimumStockLevel = data.minimumStockLevel !== undefined ? parseFloat(data.minimumStockLevel) : 5.00;
    const reorderQuantity = data.reorderQuantity !== undefined ? parseFloat(data.reorderQuantity) : 10.00;
    const batchNumber = normalizeNullableText(data.batchNumber);
    const expiryDate = normalizeNullableText(data.expiryDate);

    return await Product.create({
      ...data,
      sku,
      batchNumber,
      expiryDate,
      purchasePrice,
      sellingPrice,
      averageCost,
      minimumStockLevel,
      reorderQuantity,
      userId
    });
  }

  async updateProduct(userId, id, data) {
    const product = await this.getProductById(userId, id);
    
    if (data.productCode && data.productCode !== product.productCode) {
      const existing = await Product.findOne({ where: { productCode: data.productCode, userId } });
      if (existing) {
        const error = new Error(`Product code "${data.productCode}" already exists`);
        error.statusCode = 400;
        throw error;
      }
    }

    if (data.barcode && data.barcode.trim()) {
      const cleanBarcode = data.barcode.trim();
      if (cleanBarcode !== product.barcode) {
        const existingBarcode = await Product.findOne({
          where: {
            barcode: cleanBarcode,
            userId,
            id: { [Op.ne]: id }
          }
        });
        if (existingBarcode) {
          const error = new Error(`Barcode "${cleanBarcode}" is already assigned to "${existingBarcode.productName}"`);
          error.statusCode = 400;
          throw error;
        }
      }
    }

    const updatePayload = { ...data };
    if (Object.prototype.hasOwnProperty.call(updatePayload, 'batchNumber')) {
      updatePayload.batchNumber = normalizeNullableText(updatePayload.batchNumber);
    }
    if (Object.prototype.hasOwnProperty.call(updatePayload, 'expiryDate')) {
      updatePayload.expiryDate = normalizeNullableText(updatePayload.expiryDate);
    }

    return await product.update(updatePayload);
  }

  async deleteProduct(userId, id) {
    const product = await this.getProductById(userId, id);
    await product.destroy();
    return true;
  }
}

export default new ProductService();
