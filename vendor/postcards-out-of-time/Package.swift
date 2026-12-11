// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "PostcardsOutOfTime",
    platforms: [.iOS(.v17), .macCatalyst(.v17)],
    products: [.library(name: "PostcardsOutOfTime", targets: ["PostcardsOutOfTime"])],
    targets: [.target(name: "PostcardsOutOfTime", resources: [.process("Resources/land.json"), .copy("Resources/Envelopes")])]
)
