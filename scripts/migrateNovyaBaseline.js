import 'dotenv/config';
import mongoose from 'mongoose';
import {NvRole,NvTeamMember} from '../model/novyaTeam.model.js';
import User from '../model/user.model.js';
import {roleCatalog} from '../utils/novyaRoleCatalog.js';
import {planCatalog} from '../utils/novyaPlanCatalog.js';
import {ensurePlanVersion} from '../utils/novyaEntitlements.js';
// Dry-run never opens a database or changes existing paid subscriptions.
if(!process.argv.includes('--apply')){
 console.log(JSON.stringify({mode:'dry-run',roles:Object.keys(roleCatalog),plans:Object.keys(planCatalog),instructions:'Apply seeds with --apply. Link approved administrators explicitly using NOVYA_BOOTSTRAP_ADMIN_IDS. Existing subscriptions need a separate explicit commercial migration.'},null,2));
}else{
 if(!process.env.MONGO_DB_URL)throw new Error('MONGO_DB_URL required');
 await mongoose.connect(process.env.MONGO_DB_URL);
 try{
  for(const [slug,role]of Object.entries(roleCatalog))await NvRole.findOneAndUpdate({slug},{$setOnInsert:{slug,...role,isSystem:true}},{upsert:true});
  for(const slug of Object.keys(planCatalog))await ensurePlanVersion(slug);
  for(const id of(process.env.NOVYA_BOOTSTRAP_ADMIN_IDS||'').split(',').filter(Boolean)){
   const user=await User.findOne({_id:id,role:'admin'});if(!user)throw new Error('Configured bootstrap administrator not found');
   const role=await NvRole.findOne({slug:'platform_admin'});
   await NvTeamMember.findOneAndUpdate({user_id:user._id},{$setOnInsert:{member_code:`ADM-${user._id}`,user_id:user._id,name:user.name,email:user.email,role_id:role._id,status:'active'}},{upsert:true});
  }
  console.log('Versioned plans and role templates created; existing records and subscriptions retained.');
 }finally{await mongoose.disconnect();}
}
