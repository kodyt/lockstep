const fs = require('fs')
const path = require('path')
const dotenv = require('dotenv')
const { execFileSync } = require('child_process')
const envFile = path.join(__dirname, '../.env')
const local = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)) : {}
const env = { ...local, ...process.env }
const fail = message => { console.error(message); process.exitCode = 1 }
const project = env.EXPO_PUBLIC_SUPABASE_URL
const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY
if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(project || '')) fail('Set EXPO_PUBLIC_SUPABASE_URL to your hosted Supabase project HTTPS URL.')
let publicKey = key?.startsWith('sb_publishable_')
if (!publicKey && key?.split('.').length === 3) {
  try { publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role === 'anon' } catch {}
}
if (!publicKey) fail('Set the PUBLIC publishable/anon key. Never use a service role key.')
if (env.EXPO_PUBLIC_API_BASE && !/^https:\/\/[^/]+\/.+/.test(env.EXPO_PUBLIC_API_BASE)) fail('Release API base must be an HTTPS URL or omitted to use Supabase Edge Functions.')
if (env.EXPO_PUBLIC_API_BASE && /localhost|127\.0\.0\.1|\.local(?:[:/]|$)/i.test(env.EXPO_PUBLIC_API_BASE)) fail('Release API cannot use a local host.')
if (Object.keys(env).some(key => key.startsWith('EXPO_PUBLIC_') && /SECRET|SERVICE_ROLE|PASSWORD|PRIVATE_KEY/i.test(key))) fail('Remove server secrets from EXPO_PUBLIC_ variables.')
const purposeKeys = ['NSHealthShareUsageDescription', 'NSHealthUpdateUsageDescription']
const expoConfig = require('../app.json').expo
const expoPlist = expoConfig.ios.infoPlist
const buildProperties = expoConfig.plugins.find(plugin => Array.isArray(plugin) && plugin[0] === 'expo-build-properties')
if (buildProperties?.[1]?.ios?.enableSceneSupport !== true) fail('Expo SDK 57 requires ios.enableSceneSupport for iOS 27 launch.')
for (const purpose of purposeKeys) {
  if (typeof expoPlist[purpose] !== 'string' || !expoPlist[purpose].trim()) fail(`Missing iOS HealthKit purpose string in app.json: ${purpose}`)
}
if (process.platform === 'darwin') {
  const readPlist = file => JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', path.join(__dirname, '../ios/Lockstep', file)], { encoding: 'utf8' }))
  try {
    const nativePlist = readPlist('Info.plist')
    const sceneManifest = nativePlist.UIApplicationSceneManifest
    const applicationScenes = sceneManifest?.UISceneConfigurations?.UIWindowSceneSessionRoleApplication
    if (sceneManifest?.UIApplicationSupportsMultipleScenes !== false || !Array.isArray(applicationScenes) ||
        applicationScenes.length !== 1 || applicationScenes[0]?.UISceneDelegateClassName !== 'EXExpoAppSceneDelegate') {
      fail('The native Info.plist must declare Expo single-window UIScene support for iOS 27.')
    }
    const appDelegate = fs.readFileSync(path.join(__dirname, '../ios/Lockstep/AppDelegate.swift'), 'utf8')
    if (!/class AppDelegate:\s*ExpoAppDelegate,\s*ExpoReactNativeFactoryProvider\s*\{/.test(appDelegate) ||
        /factory\.startReactNative\s*\(/.test(appDelegate) || /UIWindow\(frame:\s*UIScreen\.main\.bounds\)/.test(appDelegate)) {
      fail('AppDelegate must provide the React Native factory and delegate window creation/startup to Expo scene support.')
    }
    for (const purpose of purposeKeys) {
      if (typeof nativePlist[purpose] !== 'string' || !nativePlist[purpose].trim()) fail(`Missing native HealthKit purpose string: ${purpose}`)
      else if (nativePlist[purpose] !== expoPlist[purpose]) fail(`Native HealthKit purpose string differs from app.json: ${purpose}`)
    }
    const entitlements = readPlist('Lockstep.entitlements')
    if (entitlements['com.apple.developer.healthkit'] !== true) fail('The native Lockstep target requires the HealthKit entitlement.')
    if (entitlements['com.apple.developer.healthkit.background-delivery']) fail('The read-only MVP must not enable HealthKit background delivery.')
  } catch (error) {
    fail(`Could not validate the native iOS property lists: ${error.message}`)
  }
}
if (!process.exitCode) console.log('Release environment preflight passed (no credentials printed).')
