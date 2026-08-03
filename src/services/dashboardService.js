import { Product, Invoice } from '../models/index.js';
import { Op } from 'sequelize';

class DashboardService {
  async getStats(userId) {
    // Total Products
    const totalProducts = await Product.count({ where: { userId } });

    // Total Bills
    const totalBills = await Invoice.count({ where: { userId } });

    // Today's Sales & Total Revenue
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const invoices = await Invoice.findAll({
      where: { userId },
      attributes: ['grandTotal', 'invoiceDate']
    });

    let todaySales = 0;
    let totalRevenue = 0;

    // Chart Data (Last 7 Days Sales)
    const chartDataMap = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateString = d.toLocaleDateString('en-US', { weekday: 'short' }); // e.g. Mon, Tue
      chartDataMap[dateString] = 0;
    }

    invoices.forEach(invoice => {
      const amount = parseFloat(invoice.grandTotal);
      totalRevenue += amount;

      const invoiceDate = new Date(invoice.invoiceDate);
      if (invoiceDate >= today) {
        todaySales += amount;
      }

      // Populate chart data
      const timeDiff = new Date().getTime() - invoiceDate.getTime();
      const daysDiff = timeDiff / (1000 * 3600 * 24);
      if (daysDiff < 7) {
        const dateStr = invoiceDate.toLocaleDateString('en-US', { weekday: 'short' });
        if (chartDataMap[dateStr] !== undefined) {
          chartDataMap[dateStr] += amount;
        }
      }
    });

    const chartData = Object.keys(chartDataMap).map(key => ({
      name: key,
      sales: chartDataMap[key]
    }));

    // Recent Bills
    const recentBills = await Invoice.findAll({
      where: { userId },
      order: [['invoiceDate', 'DESC']],
      limit: 5,
      include: ['items']
    });

    return {
      stats: {
        totalProducts,
        totalBills,
        todaySales,
        totalRevenue
      },
      chartData,
      recentBills
    };
  }
}

export default new DashboardService();
