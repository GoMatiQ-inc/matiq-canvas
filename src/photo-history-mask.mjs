const hash=/^[a-f0-9]{64}$/,key=/^(base|native:-?[0-9]+|(?:pixel|vector|adjustment):[-a-zA-Z0-9_]{1,100})$/;
export function historyMaskLayerKey(value){return typeof value==='string'&&key.test(value);}
export function historyMaskRecord(record){
 if(!record||record.kind!=='history'||typeof record.sourceHash!=='string'||!hash.test(record.sourceHash)||typeof record.maskCheckpointHash!=='string'||!hash.test(record.maskCheckpointHash)||![8,16,32].includes(record.depth)||!Number.isInteger(record.width)||record.width<1||!Number.isInteger(record.height)||record.height<1||!record.maskLayers||typeof record.maskLayers!=='object'||Array.isArray(record.maskLayers)||Object.entries(record.maskLayers).some(([name,id])=>!historyMaskLayerKey(name)||!Number.isSafeInteger(id)||id<1))throw Error('Capture a fresh history snapshot with its exact original-frame native mask members and checkpoint hash.');
 return record.maskLayers;
}
