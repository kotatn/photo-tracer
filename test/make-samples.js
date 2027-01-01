'use strict';
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'samples'));
const exe = path.join(root, 'et', 'exiftool.exe');
fs.mkdirSync(out, { recursive: true });
execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'make-samples.ps1'), '-Out', out], { stdio: 'inherit' });

const gps = (lat, lon, alt) => [`-GPSLatitude=${lat}`, `-GPSLatitudeRef=${lat}`, `-GPSLongitude=${lon}`, `-GPSLongitudeRef=${lon}`, `-GPSAltitude=${alt}`, `-GPSAltitudeRef=${alt}`];
const nikon = ['-Make=NIKON CORPORATION', '-Model=NIKON D750', '-SerialNumber=6012345', '-LensModel=24-70mm f/2.8', '-ExposureTime=1/250', '-FNumber=8', '-ISO=100', '-FocalLength=35'];
const phone = ['-Make=Google', '-Model=Pixel 8', '-LensModel=Pixel 8 back camera', '-ISO=64'];
const T = path.join(out, 'thumb.jpg');
const jobs = {
  '1.jpg': ['bridge morning.jpg', [...nikon, ...gps(51.5007, -0.1219, 12), '-DateTimeOriginal=2026:05:14 09:12:30', '-CreateDate=2026:05:14 09:12:30', '-ModifyDate=2026:05:14 09:12:30', '-Artist=Jane Sample', '-Copyright=© 2026 Jane Sample', '-Software=Ver.1.15', '-Keywords=bridge', '-Keywords=trip', '-codedcharacterset=utf8']],
  '2.jpg': ['bridge edited.jpg', [...nikon, ...gps(51.50075, -0.12195, 13), '-DateTimeOriginal=2026:05:14 09:15:02', '-CreateDate=2026:05:14 09:15:02', '-ModifyDate=2026:06:02 22:40:11', '-Artist=Jane Sample', '-Software=Adobe Photoshop 27.0 (Windows)', '-XMP-xmp:CreatorTool=Adobe Photoshop 27.0 (Windows)', '-XMP-xmpMM:OriginalDocumentID=xmp.did:7c1f0a52-demo-0001', '-XMP-iptcCore:CreatorWorkEmail=jane@example.com', `-ThumbnailImage<=${T}`]],
  '3.jpg': ['été 夏.jpg', [...phone, ...gps(41.8267, -87.6233, 181), '-DateTimeOriginal=2026:08:21 19:44:05', '-CreateDate=2026:08:21 19:44:05', '-ImageDescription=Summer, see https://example.com/album', '-Software=HDR+ 1.0']],
  '4.jpg': ['river night.jpg', [...phone, ...gps(51.4816, -0.1910, 9), '-DateTimeOriginal=2026:05:14 21:30:48', '-CreateDate=2026:05:14 21:30:48', '-Artist=Alex Example', '-XMP-xmpMM:OriginalDocumentID=xmp.did:7c1f0a52-demo-0001']],
  '5.jpg': ['from social.jpg', []],
};
for (const [src, [name, args]] of Object.entries(jobs)) {
  const to = path.join(out, name);
  fs.renameSync(path.join(out, src), to);
  if (args.length) {
    execFileSync(exe, ['-config', '', '-@', '-'], { input: ['-overwrite_original', '-q', '-charset', 'filename=utf8', ...args, to].join('\n') + '\n', stdio: ['pipe', 'inherit', 'inherit'] });
  }
}
fs.unlinkSync(T);
console.log(fs.readdirSync(out).join('\n'));
