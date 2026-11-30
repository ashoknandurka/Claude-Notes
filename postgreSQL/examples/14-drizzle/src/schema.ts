// The same shop as chapter 13, described with Drizzle's TypeScript schema builders.
import { relations, sql } from 'drizzle-orm';
import {
  bigint, check, index, integer, numeric, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex,
} from 'drizzle-orm/pg-core';

export const orderStatus = pgEnum('order_status', ['pending', 'paid', 'shipped', 'cancelled']);

export const customers = pgTable('customers', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  email: text('email').notNull(),
  fullName: text('full_name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('customers_email_key').on(t.email),
  check('customers_email_lowercase', sql`${t.email} = lower(${t.email})`),
]);

export const products = pgTable('products', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  price: numeric('price', { precision: 10, scale: 2 }).notNull(),          // string in JS: exact
  stock: integer('stock').notNull().default(0),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (t) => [
  uniqueIndex('products_sku_key').on(t.sku),
  index('products_created_at_id_idx').on(t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst()),
  check('products_price_non_negative', sql`${t.price} >= 0`),
  check('products_stock_non_negative', sql`${t.stock} >= 0`),
]);

export const orders = pgTable('orders', {
  id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
  customerId: bigint('customer_id', { mode: 'number' }).notNull().references(() => customers.id),
  status: orderStatus('status').notNull().default('pending'),
  placedAt: timestamp('placed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index('orders_customer_id_placed_at_idx').on(t.customerId, t.placedAt.desc().nullsFirst())]);

export const orderItems = pgTable('order_items', {
  orderId: bigint('order_id', { mode: 'number' }).notNull().references(() => orders.id, { onDelete: 'cascade' }),
  productId: bigint('product_id', { mode: 'number' }).notNull().references(() => products.id),
  quantity: integer('quantity').notNull(),
  unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
}, (t) => [
  primaryKey({ columns: [t.orderId, t.productId] }),
  index('order_items_product_id_idx').on(t.productId),
  check('order_items_quantity_positive', sql`${t.quantity} > 0`),
]);

// Relations are for the relational query API (db.query...). They do not create constraints.
export const customersRelations = relations(customers, ({ many }) => ({ orders: many(orders) }));
export const ordersRelations = relations(orders, ({ one, many }) => ({
  customer: one(customers, { fields: [orders.customerId], references: [customers.id] }),
  items: many(orderItems),
}));
export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, { fields: [orderItems.orderId], references: [orders.id] }),
  product: one(products, { fields: [orderItems.productId], references: [products.id] }),
}));
export const productsRelations = relations(products, ({ many }) => ({ orderItems: many(orderItems) }));
