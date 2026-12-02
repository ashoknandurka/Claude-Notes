// file: src/modules/orders/index.js
export { createMemoryOrderRepository, createSqliteOrderRepository } from './orders.repository.js';
export { createOrdersService } from './orders.service.js';
export { createOrdersRouter } from './orders.controller.js';
export { shippingStrategies } from './shipping.js';
export { placeOrderSchema } from './orders.schemas.js';
