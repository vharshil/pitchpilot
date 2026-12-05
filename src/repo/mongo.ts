import mongoose, { Schema, isValidObjectId } from 'mongoose';
import type { Call, CallRepo, NewCall } from '../types';

const SegmentSchema = new Schema(
  { index: Number, speaker: { type: String, enum: ['rep', 'customer'] }, label: String, text: String },
  { _id: false },
);

const CallSchema = new Schema(
  {
    title: { type: String, required: true },
    repName: { type: String, required: true, index: true },
    customer: { type: String, default: '' },
    status: { type: String, enum: ['queued', 'processing', 'scored', 'failed'], default: 'queued', index: true },
    rawKey: String,
    segments: [SegmentSchema],
    metrics: Schema.Types.Mixed,
    scorecard: Schema.Types.Mixed,
    grounding: Schema.Types.Mixed,
    overallScore: Number,
    model: String,
    error: String,
  },
  { timestamps: true },
);

// Compound index for the most common list query: one rep's calls, newest first.
CallSchema.index({ repName: 1, createdAt: -1 });

const CallModel = mongoose.models.Call ?? mongoose.model('Call', CallSchema);

function toCall(doc: Record<string, unknown> | null): Call | null {
  if (!doc) return null;
  const { _id, __v, ...rest } = doc;
  return { ...(rest as Omit<Call, 'id'>), id: String(_id) };
}

export class MongoCallRepo implements CallRepo {
  async create(data: NewCall) {
    const doc = await CallModel.create(data);
    return toCall(doc.toObject())!;
  }

  async findById(id: string) {
    if (!isValidObjectId(id)) return null;
    return toCall(await CallModel.findById(id).lean());
  }

  async list({ repName, status, limit }: { repName?: string; status?: Call['status']; limit: number }) {
    const query: Record<string, unknown> = {};
    if (repName) query.repName = repName;
    if (status) query.status = status;
    const docs = await CallModel.find(query).sort({ createdAt: -1 }).limit(limit).select('-segments').lean();
    return docs.map((d) => toCall(d as Record<string, unknown>)!);
  }

  async update(id: string, patch: Partial<NewCall>) {
    if (!isValidObjectId(id)) return null;
    return toCall(await CallModel.findByIdAndUpdate(id, { $set: patch }, { new: true }).lean());
  }
}

export async function connectMongo(url: string) {
  await mongoose.connect(url);
  await CallModel.syncIndexes();
}
