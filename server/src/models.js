import mongoose from 'mongoose';

const chunkSchema = new mongoose.Schema({ text: String, source: String, page: Number, embedding: [Number] }, { _id: false });
const materialSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  title: String, kind: { type: String, enum: ['syllabus','notes','past-paper','textbook'], default: 'notes' },
  chunks: [chunkSchema], topics: [{ name: String, subtopics: [String], examFrequency: { type: Number, default: 1 } }],
  createdAt: { type: Date, default: Date.now }
});
const attemptSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  quizTitle: String, score: Number, total: Number,
  answers: [{ question: String, topic: String, selected: String, correctAnswer: String, isCorrect: Boolean, explanation: String, citation: String }],
  createdAt: { type: Date, default: Date.now }
});
const userSchema = new mongoose.Schema({ name: String, email: { type: String, unique: true, lowercase: true }, password: String, studyHoursPerDay: { type: Number, default: 2 }, examDaysLeft: { type: Number, default: 7 } });
export const User = mongoose.model('User', userSchema);
export const Material = mongoose.model('Material', materialSchema);
export const Attempt = mongoose.model('Attempt', attemptSchema);
