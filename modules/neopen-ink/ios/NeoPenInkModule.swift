import ExpoModulesCore
import MLKitCommon
import MLKitDigitalInkRecognition

/// Handwriting recognition from the pen strokes, on the phone and offline (Google ML Kit Digital Ink Recognition).
/// The language model (~20 MB) is downloaded once; until it is there, `recognize` answers "downloading".
/// Everything fails soft: a problem here only means the transcription reads the image alone, as before.
public class NeoPenInkModule: Module {
  public func definition() -> ModuleDefinition {
    Name("NeoPenInk")

    AsyncFunction("prepare") { (lang: String) async -> String in
      await InkReader.shared.prepare(lang)
    }

    AsyncFunction("recognize") { (lang: String, strokes: [[Double]], preContext: String, width: Double, height: Double) async -> [String: Any] in
      await InkReader.shared.recognize(lang: lang, strokes: strokes, preContext: preContext, width: width, height: height)
    }
  }
}

actor InkReader {
  static let shared = InkReader()

  private var recognizers: [String: DigitalInkRecognizer] = [:]
  /// Downloads started (language tag → when), so we don't start them again and again.
  private var downloads: [String: Date] = [:]

  /// The model for a tag like "it", "it-IT" or "en-US": the exact one, else one for the same language.
  private func identifier(_ lang: String) -> DigitalInkRecognitionModelIdentifier? {
    let tag = lang.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: "_", with: "-")
    if tag.isEmpty { return nil }
    if let exact = try? DigitalInkRecognitionModelIdentifier.from(languageTag: tag) { return exact }
    let parts = tag.split(separator: "-").map(String.init)
    let language = parts[0].lowercased()
    let region = parts.count > 1 ? parts[parts.count - 1].uppercased() : nil
    let all = DigitalInkRecognitionModelIdentifier.modelIdentifiers(forLanguageSubtag: language)
    // plain text models only (not emoji, shapes or "-x-" variants)
    let text = all.filter { !$0.languageTag.contains("-x-") }
    if let region = region, let same = text.first(where: { $0.regionSubtag?.uppercased() == region }) { return same }
    if let plain = text.first(where: { $0.regionSubtag == nil && $0.scriptSubtag == nil }) { return plain }
    return text.sorted { $0.languageTag < $1.languageTag }.first
  }

  private func startDownload(_ model: DigitalInkRecognitionModel, tag: String) {
    if let started = downloads[tag], Date().timeIntervalSince(started) < 300 { return }
    downloads[tag] = Date()
    let conditions = ModelDownloadConditions(allowsCellularAccess: true, allowsBackgroundDownloading: true)
    _ = ModelManager.modelManager().download(model, conditions: conditions)
  }

  func prepare(_ lang: String) -> String {
    guard let id = identifier(lang) else { return "unsupported" }
    let model = DigitalInkRecognitionModel(modelIdentifier: id)
    if ModelManager.modelManager().isModelDownloaded(model) { return "ready" }
    startDownload(model, tag: id.languageTag)
    return "downloading"
  }

  func recognize(lang: String, strokes: [[Double]], preContext: String, width: Double, height: Double) async -> [String: Any] {
    guard let id = identifier(lang) else { return ["status": "unsupported", "candidates": [String]()] }
    let model = DigitalInkRecognitionModel(modelIdentifier: id)
    if !ModelManager.modelManager().isModelDownloaded(model) {
      startDownload(model, tag: id.languageTag)
      return ["status": "downloading", "candidates": [String]()]
    }
    let recognizer: DigitalInkRecognizer
    if let r = recognizers[id.languageTag] {
      recognizer = r
    } else {
      recognizer = DigitalInkRecognizer.digitalInkRecognizer(options: DigitalInkRecognizerOptions(model: model))
      recognizers[id.languageTag] = recognizer
    }
    var inkStrokes: [Stroke] = []
    for flat in strokes {
      var points: [StrokePoint] = []
      var i = 0
      while i + 2 < flat.count {
        points.append(StrokePoint(x: Float(flat[i]), y: Float(flat[i + 1]), t: Int(flat[i + 2])))
        i += 3
      }
      if !points.isEmpty { inkStrokes.append(Stroke(points: points)) }
    }
    if inkStrokes.isEmpty { return ["status": "ok", "candidates": [String]()] }
    let ink = Ink(strokes: inkStrokes)
    let area = WritingArea(width: Float(max(1, width)), height: Float(max(1, height)))
    let context = DigitalInkRecognitionContext(preContext: preContext, writingArea: area)
    return await withCheckedContinuation { (done: CheckedContinuation<[String: Any], Never>) in
      recognizer.recognize(ink: ink, context: context) { result, error in
        if let error = error {
          done.resume(returning: ["status": "error", "candidates": [String](), "error": error.localizedDescription])
          return
        }
        let texts = (result?.candidates ?? []).prefix(4).map { $0.text }
        done.resume(returning: ["status": "ok", "candidates": Array(texts)])
      }
    }
  }
}
