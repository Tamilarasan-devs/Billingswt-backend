import { Product } from '../models/index.js';
import { Op } from 'sequelize';

class ProductService {
  async getAllProducts(userId, page = 1, limit = 10, search = '') {
    const offset = (page - 1) * limit;
    
    const searchClause = search ? {
      [Op.or]: [
        { productName: { [Op.iLike]: `%${search}%` } },
        { productCode: { [Op.iLike]: `%${search}%` } }
      ]
    } : {};

    const whereClause = {
      userId,
      ...searchClause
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

  async createProduct(userId, data) {
    const { productCode } = data;
    const existing = await Product.findOne({ where: { productCode, userId } });
    if (existing) {
      const error = new Error('Product code already exists');
      error.statusCode = 400;
      throw error;
    }
    return await Product.create({ ...data, userId });
  }

  async updateProduct(userId, id, data) {
    const product = await this.getProductById(userId, id);
    
    if (data.productCode && data.productCode !== product.productCode) {
      const existing = await Product.findOne({ where: { productCode: data.productCode, userId } });
      if (existing) {
        const error = new Error('Product code already exists');
        error.statusCode = 400;
        throw error;
      }
    }

    return await product.update(data);
  }

  async deleteProduct(userId, id) {
    const product = await this.getProductById(userId, id);
    await product.destroy();
    return true;
  }
}

export default new ProductService();
