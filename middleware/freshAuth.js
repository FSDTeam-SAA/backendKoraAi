import AppError from '../errors/AppError.js';
export const requireFreshAuth=(req,_res,next)=>{
 if(!req.auth?.auth_time||Date.now()/1000-req.auth.auth_time>600)return next(new AppError(401,'Fresh authentication required; sign in again before this sensitive action'));
 next();
};
