import {test} from 'node:test';
import assert from 'node:assert/strict';
import {localImageUrl} from '../src/local-image-url.mjs';
test('Embedded and bundled image sources remain local in file and review shells',()=>{
 assert.equal(localImageUrl('data:image/png;base64,YQ==','file:///app/src/index.html'),'data:image/png;base64,YQ==');
 assert.equal(localImageUrl('./catalog/photo.png','file:///app/src/index.html'),'file:///app/src/catalog/photo.png');
 assert.equal(localImageUrl('./catalog/photo.png','https://review.invalid/tool/index.html'),'https://review.invalid/tool/catalog/photo.png');
 for(const source of ['file:///outside/photo.png','../private.png','file:///app/src/catalog/..%2fprivate.png','https://other.invalid/photo.png','javascript:alert(1)','data:text/html,hello'])assert.throws(()=>localImageUrl(source,'file:///app/src/index.html'));
 assert.throws(()=>localImageUrl('file:///app/src/catalog/photo.png','https://review.invalid/tool/index.html'));
 assert.throws(()=>localImageUrl('https://other.invalid/photo.png','https://review.invalid/tool/index.html'));
});
