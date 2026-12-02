// file: src/composition-root.js
// Dependency injection without a framework. This is the ONE place that knows every concrete class: it creates each
// object once, passes it to the objects that need it, and returns the finished application.
// Everything else receives its dependencies as arguments, so tests and scripts can swap any of them.
import { randomUUID } from 'node:crypto';
import { createMemoryDatabase, createSqliteDatabase } from './shared/database.js';
import { createEventBus } from './shared/events.js';
import { logged, pipeline, timed, validate } from './shared/pipeline.js';
import { createCatalog, createMemoryProductRepository, createSqliteProductRepository } from './modules/catalog/index.js';
import {
  createMemoryOrderRepository, createOrdersService, createSqliteOrderRepository, placeOrderSchema,
} from './modules/orders/index.js';
import { createPaymentGateway } from './modules/payments/index.js';
import { registerNotifications } from './modules/notifications/index.js';

// A factory for the whole storage layer: one switch, here, instead of `if (sqlite)` spread through the code.
const storage = {
  memory: () => {
    const db = createMemoryDatabase();
    return { db, products: createMemoryProductRepository(db), orders: createMemoryOrderRepository(db) };
  },
  sqlite: (config) => {
    const db = createSqliteDatabase(config.sqlitePath);
    return { db, products: createSqliteProductRepository(db), orders: createSqliteOrderRepository(db) };
  },
};

export function createMetrics() {
  const samples = new Map();
  return {
    record: (name, ms) => samples.set(name, [...(samples.get(name) ?? []), ms]),
    count: (name) => samples.get(name)?.length ?? 0,
  };
}

export function createContainer(config, overrides = {}) {
  const log = overrides.log ?? ((line) => console.log(line));
  const { db, products, orders } = storage[config.storage](config);
  const events = createEventBus({ log });
  const metrics = createMetrics();
  const catalog = createCatalog({ products });
  const payments = overrides.payments ?? createPaymentGateway(config.payments);
  const mailer = overrides.mailer ?? { send: async (to, text) => log(`mail to ${to}: ${text}`) };

  const ordersService = createOrdersService({
    db, orders, catalog, payments, events,
    clock: overrides.clock ?? (() => new Date()),
    ids: overrides.ids ?? randomUUID,
  });
  registerNotifications({ events, mailer });

  // Cross-cutting concerns wrap the use case; the service itself contains none of them.
  const placeOrder = pipeline(
    [logged('placeOrder', log), timed('placeOrder', metrics.record), validate(placeOrderSchema)],
    ordersService.placeOrder,
  );

  return { db, catalog, events, metrics, payments, mailer, placeOrder, getOrder: ordersService.getOrder };
}
