const {AsyncLocalStorage}=require('node:async_hooks');
// Trusted fixture callbacks run only through app.evaluate, never a renderer IPC command.
function createNativeTransport(){
 const invocation=new AsyncLocalStorage(),window=Object.create(null);
 window.canvasNativeRequest=(...args)=>{const invoke=invocation.getStore();if(!invoke)throw Error('Run the transport probe inside an owned native fixture request.');return invoke(...args);};
 return {
  evaluate(source,argument){return Function('window','argument','return ('+source+')(argument);')(window,argument);},
  deliver(args,invoke){return invocation.run(invoke,()=>window.canvasNativeRequest(...args));}
 };
}
module.exports={createNativeTransport};
