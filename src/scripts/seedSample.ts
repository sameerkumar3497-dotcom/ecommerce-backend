import 'dotenv/config';
import { prisma } from '../config/prisma';
import { slugify } from '../utils/slug';

// Sample data only. Prices are in paise (249900 = Rs 2,499.00)
const catalog: { category: string; items: [string, number][] }[] = [
  {
    category: 'Shoes',
    items: [
      ['Running Shoe X', 249900],
      ['Classic Sneakers', 189900],
      ['Leather Formal Shoes', 349900],
      ['Trail Running Shoes', 299900],
      ['Canvas Slip-ons', 99900],
      ['Sports Sandals', 79900],
      ['Hiking Boots', 449900],
      ['Kids School Shoes', 129900],
    ],
  },
  {
    category: 'Electronics',
    items: [
      ['Wireless Mouse', 79900],
      ['Mechanical Keyboard', 349900],
      ['Bluetooth Earbuds', 199900],
      ['USB-C Hub', 149900],
      ['Power Bank 20000mAh', 189900],
      ['Laptop Stand', 99900],
      ['Webcam HD', 249900],
      ['Phone Charger 19W', 59900],
    ],
  },
  {
    category: 'Clothing',
    items: [
      ['Cotton T-Shirt', 39900],
      ['Denim Jeans', 129900],
      ['Hooded Sweatshirt', 149900],
      ['Running Shorts', 69900],
      ['Formal Shirt', 99900],
      ['Winter Jacket', 299900],
      ['Cotton Socks Pack', 24900],
      ['Baseball Cap', 34900],
    ],
  },
];

async function main() {
  for (const { category, items } of catalog) {
    const cat = await prisma.category.upsert({
      where: { slug: slugify(category) },
      update: {},
      create: { name: category, slug: slugify(category) },
    });

    for (const [index, [name, pricePaise]] of items.entries()) {
      await prisma.product.upsert({
        where: { slug: slugify(name) },
        update: {},
        create: {
          name,
          slug: slugify(name),
          description: `${name}: a popular pick in ${category}.`,
          pricePaise,
          categoryId: cat.id,
          // every 5th product is out of stock, so we can test the inStock filter
          inventory: { create: { quantity: index % 5 === 4 ? 0 : 20 + index } },
        },
      });
    }
  }

  console.log('Sample catalog ready: 3 categories, 24 products');
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
