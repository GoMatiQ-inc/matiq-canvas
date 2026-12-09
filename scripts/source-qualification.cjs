const requiredSteps=[
 'Verify the preserved design approval and current production receipt',
 'Verify native component provenance and bytes',
 'Acquire all four explicitly authorized pinned qualification packages',
 'Check actual native processing and local persistence',
 'Qualify actual optional models sequentially with the current native engine',
 'Exercise the actual standalone SDK desktop shell',
 'Exercise the actual hosted SDK desktop shell'
];
const appearances=['light','dark'];
function fullyQualified(run,jobs,source){
 return run?.head_sha===source&&run.conclusion==='success'&&run.path==='.github/workflows/native-development.yml'&&run.head_repository?.full_name==='GoMatiQ-inc/matiq-canvas'&&Array.isArray(jobs)&&appearances.every(appearance=>jobs.some(job=>job.name==='desktop ('+appearance+')'&&job.conclusion==='success'&&requiredSteps.every(name=>job.steps?.some(step=>step.name===name&&step.conclusion==='success'))));
}
module.exports={fullyQualified,requiredSteps,appearances};
