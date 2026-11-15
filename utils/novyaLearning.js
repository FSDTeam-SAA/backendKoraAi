import AppError from '../errors/AppError.js';
export function assess(course,answers){
 if(!answers||typeof answers!=='object'||Array.isArray(answers))throw new AppError(400,'Provide assessment answers');
 const questions=course.quiz||[];if(!questions.length)throw new AppError(400,'Course has no assessment');
 if(Object.keys(answers).length!==questions.length||questions.some(q=>!Number.isInteger(answers[q.key])||answers[q.key]<0||answers[q.key]>=q.options.length))throw new AppError(400,'Answer each question exactly once');
 const score=Math.round(questions.filter(q=>answers[q.key]===q.correctIndex).length/questions.length*100);return{score,passed:score>=course.passPercent};
}
export function safeCourse(course){const value=course.toObject?course.toObject():course;return{...value,quiz:(value.quiz||[]).map(({correctIndex,...q})=>q)};}
export function certificateState(c,now=new Date()){return c.revokedAt?'revoked':c.expiresAt&&new Date(c.expiresAt)<=now?'expired':c.expiresAt&&new Date(c.expiresAt)-now<30*86400000?'expiring_soon':'valid';}
export function lessonState(course,completed){return completed.length===course.lessons.length?(course.quiz.length?'assessment_required':'completed'):'in_progress';}
