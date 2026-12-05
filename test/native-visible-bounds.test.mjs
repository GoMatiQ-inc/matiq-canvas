import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Rect,ActiveSelection} from 'fabric';
import {attachNativeVisibleBounds} from '../src/native-visible-bounds.mjs';
const shape=()=>new Rect({width:20,height:30,left:100,top:100,originX:'center',originY:'center',strokeWidth:0});
test('Native visible bounds follow live poses but invalidate changed glyph geometry',()=>{
 const canvas={},o=shape(),reader=attachNativeVisibleBounds(canvas,o=>o.toObject(['canvasTextWarp']));o.canvasTextWarp={bend:100};reader.set(new Map([[o,[80,40,180,160]]]));
 assert.deepEqual(canvas.nativeObjectBounds(o),{left:80,top:40,width:100,height:120});o.set({left:110,top:120});assert.deepEqual(canvas.nativeObjectBounds(o),{left:90,top:60,width:100,height:120});o.set({scaleX:2,scaleY:2});assert.deepEqual(canvas.nativeObjectBounds(o),{left:70,top:0,width:200,height:240});
 o.canvasTextWarp.bend=50;assert.equal(canvas.nativeObjectBounds(o),undefined);o.canvasTextWarp.bend=100;o.set({width:21});assert.equal(canvas.nativeObjectBounds(o),undefined);reader.dispose();
});
test('Native visible bounds include ordinary members in temporary selections and invalidate group edits',()=>{
 const canvas={},o=shape(),plain=new Rect({left:20,top:130,width:20,height:15,originX:'center',originY:'center',strokeWidth:0}),reader=attachNativeVisibleBounds(canvas);reader.set(new Map([[o,[80,40,180,160]]]));
 const active=new ActiveSelection([o,plain]);active.setCoords();assert.deepEqual(canvas.nativeObjectBounds(active),{left:10,top:40,width:170,height:120});active.set({left:active.left+10,top:active.top+5});active.setCoords();assert.deepEqual(canvas.nativeObjectBounds(active),{left:20,top:45,width:170,height:120});
 reader.set(new Map([[active,[20,45,190,165]],[o,[90,45,190,165]]]));active.set({opacity:.5});assert.equal(canvas.nativeObjectBounds(active),undefined);reader.dispose();
});
test('Native visible geometry cache clears safely and restores only its own reader',()=>{
 const old=()=>({left:-1,top:-2,width:3,height:4}),canvas={nativeObjectBounds:old},o=shape(),reader=attachNativeVisibleBounds(canvas);reader.set(new Map([[o,[80,40,180,160]]]));reader.clear();assert.deepEqual(canvas.nativeObjectBounds(o),old());reader.dispose();assert.equal(canvas.nativeObjectBounds,old);
 const base={nativeObjectBounds:old},inherited=Object.create(base),a=attachNativeVisibleBounds(inherited);a.dispose();assert(!Object.hasOwn(inherited,'nativeObjectBounds'));
 const b=attachNativeVisibleBounds(canvas),later=()=>undefined;canvas.nativeObjectBounds=later;b.dispose();assert.equal(canvas.nativeObjectBounds,later);
});
