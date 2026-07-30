import { Product } from '../models/index.js';
import { Op } from 'sequelize';

class ProductService {
  async getAllProducts(page = 1, limit = 10, search = '') {
    const offset = (page - 1) * limit;
    
    const whereClause = search ? {
      [Op.or]: [
        { productName: { [Op.iLike]: `%${search}%` } },
        { productCode: { [Op.iLike]: `%${search}%` } }
      ]
    } : {};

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

  async getProductById(id) {
    const product = await Product.findByPk(id);
    if (!product) {
      const error = new Error('Product not found');
      error.statusCode = 404;
      throw error;
    }
    return product;
  }

  async createProduct(data) {
    const { productCode } = data;
    const existing = await Product.findOne({ where: { productCode } });
    if (existing) {
      const error = new Error('Product code already exists');
      error.statusCode = 400;
      throw error;
    }
    return await Product.create(data);
  }

  async updateProduct(id, data) {
    const product = await this.getProductById(id);
    
    if (data.productCode && data.productCode !== product.productCode) {
      const existing = await Product.findOne({ where: { productCode: data.productCode } });
      if (existing) {
        const error = new Error('Product code already exists');
        error.statusCode = 400;
        throw error;
      }
    }

    return await product.update(data);
  }

  async deleteProduct(id) {
    const product = await this.getProductById(id);
    await product.destroy();
    return true;
  }
}

export default new ProductService();
