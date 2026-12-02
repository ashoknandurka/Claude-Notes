// file: src/mongo/models.js
import { Schema } from 'mongoose';

const productSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  nameLower: { type: String, required: true, select: false },       // for case-insensitive uniqueness
  priceInCents: { type: Number, required: true, min: 0, validate: Number.isInteger },
  category: { type: String, required: true, enum: ['books', 'games', 'music', 'electronics'] },
  stock: { type: Number, default: 0, min: 0 },
}, {
  timestamps: true,                                    // createdAt and updatedAt, maintained by Mongoose
  strict: 'throw',                                     // unknown fields are an error, not silently dropped
  optimisticConcurrency: true,                         // save() fails if someone else changed the document
});
productSchema.pre('validate', function () { if (this.name) this.nameLower = this.name.toLowerCase(); });
productSchema.index({ nameLower: 1 }, { unique: true });
// Equality first, then sort, then range (the "ESR" rule): serves "category X, sorted by price".
productSchema.index({ category: 1, priceInCents: 1, _id: 1 });
productSchema.index({ createdAt: -1, _id: -1 });

// An order embeds its items: they are always read with the order, never on their own,
// and must keep the price paid even if the product's price changes later.
const orderSchema = new Schema({
  userId: { type: Schema.Types.ObjectId, required: true, index: true },
  items: {
    type: [{
      productId: { type: Schema.Types.ObjectId, required: true },
      name: { type: String, required: true },
      priceInCents: { type: Number, required: true },
      quantity: { type: Number, required: true, min: 1 },
    }],
    validate: [(items) => items.length > 0 && items.length <= 100, 'An order has 1 to 100 items'],
  },
  totalInCents: { type: Number, required: true },
  status: { type: String, enum: ['pending', 'paid', 'shipped', 'cancelled'], default: 'pending' },
}, { timestamps: true });
orderSchema.index({ userId: 1, createdAt: -1 });

export function registerModels(conn) {
  return {
    Product: conn.model('Product', productSchema),
    Order: conn.model('Order', orderSchema),
  };
}
