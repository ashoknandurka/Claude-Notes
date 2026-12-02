// file: errors/cause.mjs
class AppError extends Error {
  constructor(message, { code, isOperational = true, ...options } = {}) {
    super(message, options);                   // options.cause is set by Error itself
    this.name = new.target.name;
    this.code = code;
    this.isOperational = isOperational;
  }
}
class PaymentError extends AppError {}

async function callGateway() {
  throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
}
async function pay() {
  try { await callGateway(); } catch (err) {
    throw new PaymentError('Could not charge the card', { code: 'GATEWAY_DOWN', cause: err });
  }
}
try { await pay(); } catch (e) {
  console.log(e.name, '|', e.code, '|', e.message);
  console.log('caused by:', e.cause.code, '|', e.cause.message);
  console.log(e instanceof PaymentError, e instanceof AppError, e instanceof Error);
  console.log('JSON of a plain Error:', JSON.stringify(new Error('lost')));
}
