import AVFoundation
import AppKit
// frames.swift <video> <outdir> <stepSeconds> <maxWidth>
let args = CommandLine.arguments
let url = URL(fileURLWithPath: args[1])
let out = URL(fileURLWithPath: args[2])
let step = Double(args[3]) ?? 0.5
let maxW = CGFloat(Double(args[4]) ?? 640)
try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
let asset = AVURLAsset(url: url)
let dur = CMTimeGetSeconds(asset.duration)
let track = asset.tracks(withMediaType: .video).first!
let size = track.naturalSize.applying(track.preferredTransform)
print("duration", dur, "size", abs(size.width), abs(size.height), "fps", track.nominalFrameRate, "audio tracks", asset.tracks(withMediaType: .audio).count)
let gen = AVAssetImageGenerator(asset: asset)
gen.appliesPreferredTrackTransform = true
gen.maximumSize = CGSize(width: maxW, height: maxW)
gen.requestedTimeToleranceBefore = CMTime(value: 1, timescale: 30)
gen.requestedTimeToleranceAfter = CMTime(value: 1, timescale: 30)
var t = 0.0
var i = 0
while t < dur {
  let time = CMTime(seconds: t, preferredTimescale: 600)
  if let cg = try? gen.copyCGImage(at: time, actualTime: nil) {
    let rep = NSBitmapImageRep(cgImage: cg)
    let data = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.7])!
    try! data.write(to: out.appendingPathComponent(String(format: "f%03d_%05.2fs.jpg", i, t)))
  }
  t += step; i += 1
}
print("wrote", i, "frames")
