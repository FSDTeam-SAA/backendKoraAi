export const roleCatalog={
 platform_admin:{name:'Platform Admin',permissions:['*']},
 sales_partner:{name:'Sales Partner',permissions:['sales.read','sales.write','kora.read','kora.write','learn.read']},
 sales_lead:{name:'Sales Team Lead',permissions:['sales.read','sales.write','sales.team','tasks.team.read','tasks.team.write','kora.read','kora.write','learn.read']},
 supporter:{name:'Supporter',permissions:['support.read','support.write','kora.read','kora.write','learn.read']},
 support_lead:{name:'Support Team Lead',permissions:['support.read','support.write','support.team','tasks.team.read','tasks.team.write','kora.read','kora.write','learn.read']},
 developer:{name:'Developer',permissions:['devops.read','devops.write','kora.read','kora.write','learn.read']},
 developer_lead:{name:'Developer Team Lead',permissions:['devops.read','devops.write','devops.team','tasks.team.read','tasks.team.write','kora.read','kora.write','learn.read']},
 hr:{name:'HR Specialist',permissions:['people.read','people.write','learn.read','kora.read','kora.write']},
 head_of_people:{name:'Head of People',permissions:['people.read','people.write','people.team','learn.read','learn.oversight','tasks.team.read','tasks.team.write','kora.read','kora.write']},
};
