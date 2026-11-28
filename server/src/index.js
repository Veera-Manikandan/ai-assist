import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import pdf from 'pdf-parse';
import rateLimit from 'express-rate-limit';
import { User, Material, Attempt } from './models.js';
import { generate, embed, cosine } from './ai.js';

const app = express();
app.use(cors({ origin: process.env.CLIENT_URL?.split(',') || true }));
app.use(express.json({ limit: '2mb' }));
app.use('/api', rateLimit({ windowMs: 60_000, limit: 120 }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12*1024*1024 } });
const sign = u => jwt.sign({ id: u._id, email: u.email }, process.env.JWT_SECRET || 'dev-secret-change-me', { expiresIn: '7d' });
const auth = async (req,res,next) => { try { const token=(req.headers.authorization||'').replace('Bearer ',''); const payload=jwt.verify(token,process.env.JWT_SECRET||'dev-secret-change-me'); req.user=await User.findById(payload.id); if(!req.user) return res.status(401).json({message:'Account not found'}); next(); } catch { res.status(401).json({message:'Please sign in again'}); } };
const clean = s => String(s||'').replace(/\s+/g,' ').trim();
function splitChunks(text, source) {
  const paragraphs = text.split(/\n{1,}/).map(clean).filter(x=>x.length>45);
  const chunks=[]; let buffer=''; let page=1;
  for(const p of (paragraphs.length?paragraphs:[text])) { if((buffer+p).length>1000 && buffer){ chunks.push({text:buffer,source,page}); buffer=''; page++; } buffer += p+'\n'; }
  if(buffer.trim()) chunks.push({text:buffer.trim(),source,page});
  return chunks.slice(0,100);
}
function fallbackTopics(chunks) {
  const words=['Introduction','Fundamentals','Key concepts','Applications','Advantages and limitations','Process and architecture','Examples'];
  return chunks.slice(0, Math.min(7,chunks.length)).map((c,i)=>({name: words[i] || `Topic ${i+1}`,subtopics:[c.text.slice(0,75)],examFrequency:1}));
}

async function retrieve(userId, query, limit = 5) {
  const mats = await Material.find({ user: userId });

  const all = mats.flatMap(m =>
    (m.chunks || []).map(c => ({
      ...c.toObject?.() ?? c,
      material: m.title
    }))
  );

  if (!all.length) return [];

  const qv = await embed(query);

  if (qv && all.some(c => c.embedding?.length)) {
    return all
      .map(c => ({
        ...c,
        score: c.embedding?.length
          ? cosine(qv, c.embedding)
          : 0
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  const terms = clean(query)
    .toLowerCase()
    .split(/\W+/)
    .filter(term => term.length > 2);

  return all
    .map(c => {
      const chunkText = String(c.text ?? c.content ?? '');

      const score = terms.filter(term =>
        chunkText.toLowerCase().includes(term)
      ).length / (terms.length || 1);

      return { ...c, text: chunkText, score };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

app.get('/api/health',(_,res)=>res.json({status:'ok',service:'AI Study Doctor API'}));
app.post('/api/auth/register',async(req,res)=>{try{const {name,email,password}=req.body;if(!name||!email||!password||password.length<6)return res.status(400).json({message:'Name, email and password (6+ characters) are required'});if(await User.findOne({email}))return res.status(409).json({message:'Email already registered'});const user=await User.create({name,email,password:await bcrypt.hash(password,10)});res.status(201).json({token:sign(user),user:{id:user._id,name:user.name,email:user.email}});}catch(e){res.status(500).json({message:e.message});}});
app.post('/api/auth/login',async(req,res)=>{try{const user=await User.findOne({email:String(req.body.email||'').toLowerCase()});if(!user||!await bcrypt.compare(req.body.password||'',user.password))return res.status(401).json({message:'Invalid email or password'});res.json({token:sign(user),user:{id:user._id,name:user.name,email:user.email}});}catch(e){res.status(500).json({message:e.message});}});
app.get('/api/auth/me',auth,(req,res)=>res.json({user:{id:req.user._id,name:req.user.name,email:req.user.email,studyHoursPerDay:req.user.studyHoursPerDay,examDaysLeft:req.user.examDaysLeft}}));
app.put('/api/settings',auth,async(req,res)=>{req.user.studyHoursPerDay=Math.max(0.5,Math.min(12,Number(req.body.studyHoursPerDay)||2));req.user.examDaysLeft=Math.max(1,Math.min(365,Number(req.body.examDaysLeft)||7));await req.user.save();res.json({message:'Study preferences saved'});});
app.post('/api/materials',auth,upload.single('file'),async(req,res)=>{try{let text=clean(req.body.text),title=clean(req.body.title)||req.file?.originalname||'Study material';if(req.file){if(req.file.mimetype==='application/pdf'){const parsed=await pdf(req.file.buffer);text=parsed.text;}else text=req.file.buffer.toString('utf8');}if(!text||text.length<30)return res.status(400).json({message:'Could not extract enough text. Upload a text-based PDF or paste at least 30 characters.'});const chunks=splitChunks(text,title);for(const c of chunks)c.embedding=await embed(c.text)||[];const material=await Material.create({user:req.user._id,title,kind:req.body.kind||'notes',chunks});const topicResult=await generate(`Extract 4-10 distinct syllabus topics from the source. Return JSON {"topics":[{"name":"...","subtopics":["..."],"examFrequency":1}]}. Do not add outside knowledge. Source:\n${chunks.slice(0,12).map(c=>c.text).join('\n').slice(0,9000)}`,()=>({topics:fallbackTopics(chunks)}));material.topics=topicResult.topics||fallbackTopics(chunks);await material.save();res.status(201).json({material:{id:material._id,title,kind:material.kind,chunkCount:chunks.length,topics:material.topics,createdAt:material.createdAt},message:'Material processed and indexed'});}catch(e){console.error(e);res.status(500).json({message:'Material processing failed: '+e.message});}});
app.get('/api/materials',auth,async(req,res)=>{const docs=await Material.find({user:req.user._id}).select('title kind topics createdAt chunks');res.json({materials:docs.map(m=>({id:m._id,title:m.title,kind:m.kind,topics:m.topics,chunkCount:m.chunks.length,createdAt:m.createdAt}))});});
app.delete('/api/materials/:id',auth,async(req,res)=>{await Material.deleteOne({_id:req.params.id,user:req.user._id});res.json({message:'Material deleted'});});
app.get('/api/topics',auth,async(req,res)=>{const mats=await Material.find({user:req.user._id});const map=new Map();for(const m of mats)for(const t of m.topics){const key=t.name.toLowerCase();if(!map.has(key))map.set(key,{...t.toObject(),sources:[]});map.get(key).sources.push(m.title);}const attempts=await Attempt.find({user:req.user._id});const topics=[...map.values()].map(t=>{const rows=attempts.flatMap(a=>a.answers).filter(a=>a.topic===t.name);const pct=rows.length?Math.round(rows.filter(a=>a.isCorrect).length/rows.length*100):null;return {...t,accuracy:pct,level:pct===null?'Not tested':pct<50?'Weak':pct<80?'Medium':'Strong',attempted:rows.length};});res.json({topics});});
app.post('/api/quiz/generate',auth,async(req,res)=>{try{const topic=clean(req.body.topic);const ownedMaterials=await Material.find({user:req.user._id}).select('topics');const topicNames=[...new Set(ownedMaterials.flatMap(m=>m.topics.map(t=>t.name)))];const context=await retrieve(req.user._id,topic||'key concepts definitions principles examples',8);if(!context.length)return res.status(400).json({message:'Upload study material first to generate a source-grounded quiz.'});const source=context.map((c,i)=>`[S${i+1}] ${c.source}, section/page ${c.page}: ${c.text}`).join('\n\n');const result=await generate(`Create exactly 5 multiple-choice questions using ONLY the source excerpts below. Do not use outside facts. Return JSON {"questions":[{"question":"...","options":["A...","B...","C...","D..."],"correctAnswer":"exact option text","explanation":"...","topic":"topic name","citation":"[S1] source and page"}]}. Topic focus: ${topic||'all topics'}. For the topic field, use exactly one of these syllabus labels: ${topicNames.join('; ')}. Every question must have a citation.\n${source}`,()=>({questions:context.slice(0,5).map((c,i)=>({question:`According to ${c.source}, which statement best reflects this section?`,options:[c.text.slice(0,85),`The opposite of the section's main idea`,`A detail not stated in the source`,`None of the above`],correctAnswer:c.text.slice(0,85),explanation:`The source states: ${c.text.slice(0,180)}`,topic:topic||topicNames[0]||'Key concepts',citation:`${c.source}, section/page ${c.page}`}))}));const questions=(result.questions||[]).slice(0,5).map((q,i)=>({...q,id:String(i+1)}));if(!questions.length)return res.status(422).json({message:'Could not generate questions from retrieved content. Try a different topic.'});res.json({quizId:new Date().getTime().toString(),title:topic?`${topic} diagnostic`:'Knowledge check',questions,sourceCount:context.length});}catch(e){res.status(500).json({message:e.message});}});
app.post('/api/quiz/submit',auth,async(req,res)=>{try{const {title,answers=[]}=req.body;const evaluated=await Promise.all(answers.map(async a=>{const context=await retrieve(req.user._id,a.question+' '+a.topic,3);const prompt=`Evaluate the student's response using ONLY the source. Return JSON {"isCorrect":true,"explanation":"...","correctAnswer":"..."}. Be fair to equivalent wording.\nQuestion: ${a.question}\nStudent answer: ${a.selected}\nExpected answer: ${a.correctAnswer}\nSource: ${context.map(c=>c.text).join('\n').slice(0,4000)}`;const grade=await generate(prompt,()=>({isCorrect:String(a.selected).trim().toLowerCase()===String(a.correctAnswer).trim().toLowerCase(),explanation:a.explanation,correctAnswer:a.correctAnswer}));return {...a,isCorrect:!!grade.isCorrect,explanation:grade.explanation||a.explanation,correctAnswer:grade.correctAnswer||a.correctAnswer};}));const score=evaluated.filter(a=>a.isCorrect).length;const attempt=await Attempt.create({user:req.user._id,quizTitle:title||'Diagnostic quiz',score,total:evaluated.length,answers:evaluated});res.json({attemptId:attempt._id,score,total:evaluated.length,percentage:Math.round(score/(evaluated.length||1)*100),answers:evaluated});}catch(e){res.status(500).json({message:e.message});}});
app.get('/api/report',auth,async(req,res)=>{const [topics,attempts]=await Promise.all([Material.find({user:req.user._id}),Attempt.find({user:req.user._id}).sort({createdAt:-1})]);const topicMap=new Map();for(const m of topics)for(const t of m.topics)if(!topicMap.has(t.name))topicMap.set(t.name,t);const all=[...topicMap.values()].map(t=>{const rows=attempts.flatMap(a=>a.answers).filter(a=>a.topic===t.name);const correct=rows.filter(a=>a.isCorrect).length;const accuracy=rows.length?Math.round(correct/rows.length*100):0;return {name:t.name,accuracy,attempted:rows.length,correct,level:rows.length===0?'Not tested':accuracy<50?'Weak':accuracy<80?'Medium':'Strong',reason:rows.length===0?'No diagnostic evidence yet. Take a quiz to assess this topic.':accuracy<50?`You answered ${rows.length-correct} of ${rows.length} questions incorrectly. Prioritize concept review and practice.`:accuracy<80?`You answered ${correct} of ${rows.length} correctly. Review missed concepts and practise again.`:'Consistent performance: maintain this topic with a short spaced review.'};}).sort((a,b)=>a.accuracy-b.accuracy);res.json({topics:all,attempts:attempts.slice(0,10).map(a=>({id:a._id,title:a.quizTitle,score:a.score,total:a.total,percentage:Math.round(a.score/(a.total||1)*100),date:a.createdAt})),summary:{weak:all.filter(t=>t.level==='Weak').length,medium:all.filter(t=>t.level==='Medium').length,strong:all.filter(t=>t.level==='Strong').length,untested:all.filter(t=>t.level==='Not tested').length}});});
app.post('/api/plan',auth,async(req,res)=>{try{const days=Math.max(1,Number(req.body.days)||req.user.examDaysLeft),hours=Math.max(.5,Number(req.body.hoursPerDay)||req.user.studyHoursPerDay);const report=await (await fetch(`http://127.0.0.1:${process.env.PORT||5000}/api/report`,{headers:{authorization:req.headers.authorization}})).json();const topics=report.topics||[];if(!topics.length)return res.status(400).json({message:'Upload material and take a diagnostic quiz to create a personalized plan.'});const result=await generate(`Create a realistic ${days}-day study plan with ${hours} hours per day. Prioritize weak topics and untested topics, then medium. Return JSON {"plan":[{"day":1,"sessions":[{"topic":"...","durationMinutes":45,"activity":"...","reason":"..."}]}]}. Topics and evidence: ${JSON.stringify(topics)}`,()=>({plan:Array.from({length:days},(_,i)=>({day:i+1,sessions:topics.slice(0,3).map(t=>({topic:t.name,durationMinutes:Math.round(hours*60/Math.min(3,topics.length)),activity:t.level==='Weak'?'Relearn core concepts, make a summary, then solve 5 practice questions':'Active recall and solve practice questions',reason:t.reason}))}))}));res.json({plan:result.plan||[],days,hoursPerDay:hours});}catch(e){res.status(500).json({message:e.message});}});
app.post('/api/chat',auth,async(req,res)=>{try{const question=clean(req.body.question);if(!question)return res.status(400).json({message:'Enter a question'});const context=await retrieve(req.user._id,question,5);if(!context.length)return res.status(400).json({message:'Upload study material first. I can only answer from your own sources.'});const result=await generate(`Answer the student's question using ONLY the provided excerpts. If the answer is not present, say the uploaded material does not contain enough information. Include citations like [S1]. Return JSON {"answer":"...","citations":["..."]}.\nQuestion: ${question}\n${context.map((c,i)=>`[S${i+1}] ${c.source}, page ${c.page}: ${c.text}`).join('\n\n')}`,()=>({answer:context.map(c=>c.text).join('\n\n').slice(0,1200),citations:context.map(c=>`${c.source}, page ${c.page}`)}));res.json(result);}catch(e){res.status(500).json({message:e.message});}});
app.get('/api/progress',auth,async(req,res)=>{const attempts=await Attempt.find({user:req.user._id}).sort({createdAt:1});res.json({progress:attempts.map(a=>({date:a.createdAt,score:Math.round(a.score/(a.total||1)*100),title:a.quizTitle})),totalAttempts:attempts.length});});

async function start(){try{if(process.env.MONGODB_URI)await mongoose.connect(process.env.MONGODB_URI);else throw new Error('MONGODB_URI is missing');const email=process.env.DEMO_EMAIL||'demo@studydoctor.ai';let demo=await User.findOne({email});if(!demo){demo=await User.create({name:'Demo Student',email,password:await bcrypt.hash(process.env.DEMO_PASSWORD||'Study123!',10)});console.log('Demo account created:',email);}const demoMaterial=await Material.findOne({user:demo._id});if(!demoMaterial){await Material.create({user:demo._id,title:'Sample Notes - Data Structures',kind:'notes',chunks:[{source:'Sample Notes - Data Structures',page:1,text:'An array is a linear data structure that stores elements in contiguous memory locations. Elements are accessed using an index, usually in constant time O(1). Insertion and deletion in the middle may require shifting elements and can take O(n) time.'},{source:'Sample Notes - Data Structures',page:2,text:'A linked list is a linear data structure made of nodes. Each node stores data and a reference to the next node. Unlike arrays, linked list nodes do not need contiguous memory. Accessing an element requires traversal and takes O(n) time, while insertion after a known node can take O(1).'}, {source:'Sample Notes - Data Structures',page:3,text:'A stack follows the Last In, First Out (LIFO) principle. The main operations are push, which inserts an element, pop, which removes the top element, and peek, which reads the top element. These operations typically take O(1) time.'},{source:'Sample Notes - Data Structures',page:4,text:'A queue follows the First In, First Out (FIFO) principle. Enqueue adds an element at the rear and dequeue removes an element from the front. Queues are used in scheduling, buffering and breadth-first search.'},{source:'Sample Notes - Data Structures',page:5,text:'A binary search tree is a binary tree where values in the left subtree are smaller than the node and values in the right subtree are greater. Search, insertion and deletion take O(log n) on average in a balanced tree, but can degrade to O(n) when the tree becomes skewed.'}],topics:[{name:'Arrays',subtopics:['Contiguous memory','Index-based access','Insertion and deletion'],examFrequency:4},{name:'Linked Lists',subtopics:['Nodes and pointers','Traversal','Insertion and deletion'],examFrequency:3},{name:'Stacks and Queues',subtopics:['LIFO and FIFO','Push, pop, enqueue, dequeue'],examFrequency:4},{name:'Binary Search Trees',subtopics:['BST property','Search and insertion complexity'],examFrequency:2}]});console.log('Seeded sample study material for demo account.');}app.listen(process.env.PORT||5000,()=>console.log(`API running on http://localhost:${process.env.PORT||5000}`));}catch(e){console.error('Startup failed:',e.message);process.exit(1);}}
start();
