const {build}=require('../package.json'),{target}=require('./release-integrity.cjs');
const selected=target(process.env.CANVAS_RELEASE_TARGET),[platform,arch]=selected.split('-'),version=process.env.CANVAS_RELEASE_VERSION||require('../package.json').version,output=process.env.CANVAS_RELEASE_OUTPUT||'dist';
if(platform!==process.platform)throw Error('Package Canvas on the actual target operating system.');
if(!/^\d+\.\d+\.\d+$/.test(version)||!['dist','upgrade-target'].includes(output))throw Error('Use a stable version and an owned release output.');
const config={...build,artifactName:'Canvas-'+version+'-'+selected+'.'+String.fromCharCode(36)+'{ext}',extraMetadata:{version},directories:{...build.directories,output},extraResources:[{from:'native/bin/'+selected,to:'canvas-native/'+selected},{from:'vendor/designcraft/assets/fonts',to:'canvas-fonts'}],publish:{provider:'github',owner:'GoMatiQ-inc',repo:'matiq-canvas',releaseType:'draft'}};
if(platform==='darwin'){
 if(!process.env.CSC_NAME?.startsWith('Developer ID Application:')||!process.env.CSC_INSTALLER_NAME?.startsWith('Developer ID Installer:')||!process.env.APPLE_ID||!process.env.APPLE_TEAM_ID||!process.env.APPLE_APP_SPECIFIC_PASSWORD)throw Error('Configure the existing Apple application and installer identities and notarization credentials.');
 config.forceCodeSigning=true;config.mac={...build.mac,target:[{target:'pkg',arch:[arch]},{target:'zip',arch:[arch]}],identity:process.env.CSC_NAME.slice('Developer ID Application:'.length).trim(),hardenedRuntime:true,entitlements:'scripts/entitlements.mac.plist',entitlementsInherit:'scripts/entitlements.mac.plist',notarize:true};

 config.pkg={identity:process.env.CSC_INSTALLER_NAME.slice('Developer ID Installer:'.length).trim(),installLocation:'/Applications',allowAnywhere:false,allowCurrentUserHome:false,allowRootDirectory:true,isRelocatable:false};
}else if(platform==='win32'){
 for(const key of ['MATIQ_WINDOWS_PUBLISHER','MATIQ_AZURE_SIGN_ENDPOINT','MATIQ_AZURE_SIGN_ACCOUNT','MATIQ_AZURE_SIGN_PROFILE','AZURE_CLIENT_ID','AZURE_TENANT_ID'])if(!process.env[key])throw Error('Configure the existing validated Windows company signer: '+key);
 if(!/^https:\/\/[a-z0-9]+\.codesigning\.azure\.net\/?$/.test(process.env.MATIQ_AZURE_SIGN_ENDPOINT))throw Error('Use the existing official Azure code-signing endpoint.');
 config.forceCodeSigning=true;config.win={...build.win,target:[{target:'nsis',arch:[arch]}],signExts:['.dll','.node'],verifyUpdateCodeSignature:true,azureSignOptions:{endpoint:process.env.MATIQ_AZURE_SIGN_ENDPOINT,codeSigningAccountName:process.env.MATIQ_AZURE_SIGN_ACCOUNT,certificateProfileName:process.env.MATIQ_AZURE_SIGN_PROFILE,publisherName:process.env.MATIQ_WINDOWS_PUBLISHER}};config.nsis={oneClick:false,allowToChangeInstallationDirectory:true};
}else config.linux={...build.linux,target:[{target:'AppImage',arch:[arch]}],category:'Graphics'};
module.exports=config;
