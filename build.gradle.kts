plugins {
    java
    application
    id("com.diffplug.spotless") version "6.23.3"
    eclipse
    id("org.teavm") version "0.15.0"
}

repositories {
    mavenCentral()
}

dependencies {
    // Apache Commons IO
    implementation("commons-io:commons-io:2.14.0")

    // Apache Commons Lang
    implementation("org.apache.commons:commons-lang3:3.18.0")

    // Apache Commons Math
    implementation("org.apache.commons:commons-math3:3.2")

    // Imgscalr (Java Image Scaling Library)
    implementation("org.imgscalr:imgscalr-lib:4.2")

    // JSON.simple
    implementation("com.googlecode.json-simple:json-simple:1.1.1")

    implementation("com.github.wendykierp:JTransforms:3.2")
    testImplementation(platform("org.junit:junit-bom:5.10.2"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
    implementation("com.formdev:flatlaf:3.6.2")

    // TeaVM-only browser interop annotations/API. Keep these out of the JVM runtime classpath.
    add("teavm", "org.teavm:teavm-jso:0.15.0")
    add("teavm", "org.teavm:teavm-jso-apis:0.15.0")
    add("teavm", "org.teavm:teavm-core:0.15.0")
}


teavm {
    all {
        mainClass = "nortantis.teavm.NortantisWasmEntrypoint"
    }
    wasmGC {
        targetFileName = "nortantis-editor.wasm"
        relativePathInOutputDir = "wasm-gc"
        copyRuntime = true
        modularRuntime = false
        sourceMap = true
        debugInformation = true
        obfuscated = false
        minDirectBuffersSize = 64
        sharedBuffer = false
    }
}

val nortantisWasmOutputDir = layout.buildDirectory.dir("generated/teavm/wasm-gc")
val nortantisWasmFile = nortantisWasmOutputDir.map { it.file("nortantis-editor.wasm") }

tasks.named("generateWasmGC") {
    doFirst {
        println("[nortantis-teavm] TeaVM WebAssembly GC compilation starting")
        println("[nortantis-teavm] mainClass=nortantis.teavm.NortantisWasmEntrypoint")
        println("[nortantis-teavm] output=${nortantisWasmFile.get().asFile.absolutePath}")
        println("[nortantis-teavm] sharedBuffer=false; minDirectBuffersSize=64 MiB")
        println("[nortantis-teavm] reachableExports=probe,installResource,initializeResources,openProject,edit,history,query,iconPreview,currentProject")
        println("[nortantis-teavm] original Java editor commands and incremental renderer run in Worker; transport=RGBA; initial generation/export remain on JVM")
    }
    doLast {
        val wasm = nortantisWasmFile.get().asFile
        println("[nortantis-teavm] generateWasmGC finished; exists=${wasm.isFile}; bytes=${if (wasm.isFile) wasm.length() else 0}")
    }
}

tasks.named("copyWasmGCRuntime") {
    doFirst {
        println("[nortantis-teavm] copying TeaVM Wasm GC runtime next to module")
    }
}

tasks.register("verifyNortantisWasm") {
    group = "verification"
    description = "Verify that TeaVM produced a real WebAssembly binary for the browser editor"
    dependsOn("buildWasmGC")
    doLast {
        val wasm = nortantisWasmFile.get().asFile
        check(wasm.isFile) { "TeaVM output is missing: ${wasm.absolutePath}" }
        val header = wasm.inputStream().use { input -> ByteArray(4).also { bytes -> check(input.read(bytes) == 4) { "TeaVM output is too short" } } }
        check(header.contentEquals(byteArrayOf(0x00, 0x61, 0x73, 0x6d))) {
            "TeaVM output does not start with the WebAssembly magic 00 61 73 6d"
        }
        val runtime = File(wasm.parentFile, "nortantis-editor.wasm-runtime.js")
        check(runtime.isFile) { "TeaVM Wasm GC runtime is missing: ${runtime.absolutePath}" }
        println("[nortantis-teavm] verified wasm magic=00 61 73 6d")
        println("[nortantis-teavm] wasmBytes=${wasm.length()}")
        println("[nortantis-teavm] runtimeBytes=${runtime.length()}")
    }
}

tasks.register("buildEditorWasm") {
    group = "build"
    description = "Build and verify the Nortantis TeaVM/WebAssembly GC editor runtime"
    dependsOn("verifyNortantisWasm")
    doLast {
        println("[nortantis-teavm] browser editor Wasm build complete")
    }
}

tasks.register<Sync>("syncNortantisWasmResources") {
    group = "build"
    description = "Copy TeaVM Wasm GC output into the runRest classpath"
    dependsOn("buildWasmGC", "processResources")
    from(nortantisWasmOutputDir) {
        include("nortantis-editor.wasm*")
    }
    into(layout.buildDirectory.dir("resources/main/nortantis/rest/editor/wasm"))
}

application {
    mainClass.set("nortantis.swing.MainWindow")
    applicationDefaultJvmArgs = listOf(
        "--enable-native-access=ALL-UNNAMED",
    )
}

java {
    sourceCompatibility = JavaVersion.VERSION_21
    targetCompatibility = JavaVersion.VERSION_21
}

tasks.withType<JavaCompile> {
    options.encoding = "UTF-8"
    options.compilerArgs.addAll(listOf("-Xlint:deprecation", "-Xlint:unchecked"))
}

tasks.jar {
    dependsOn("buildWasmGC")
    duplicatesStrategy = DuplicatesStrategy.EXCLUDE
    manifest {
        attributes("Main-Class" to "nortantis.swing.MainWindow")
    }
    from(configurations.runtimeClasspath.get().map { if (it.isDirectory) it else zipTree(it) }) {
        exclude("META-INF/*.SF", "META-INF/*.DSA", "META-INF/*.RSA")
    }
    from(sourceSets.main.get().output) {
        from("assets") {
            into("assets")
        }
    }
    from(nortantisWasmOutputDir) {
        include("nortantis-editor.wasm*")
        into("nortantis/rest/editor/wasm")
    }
    archiveFileName.set("Nortantis.jar")
}

tasks.test {
    jvmArgs = listOf(
        "-ea", "--enable-native-access=ALL-UNNAMED", "-Dfile.encoding=UTF-8", "-Dsun.java2d.d3d=false", "-Xmx3g",
        "--add-opens", "java.base/java.nio=ALL-UNNAMED",
    )
    useJUnitPlatform()
    // Benchmarks are gated by @EnabledIfSystemProperty(named = "runBenchmarks", matches = "true"), so they are skipped during normal
    // test runs. Forward the flag from the Gradle invocation so `./gradlew test -DrunBenchmarks=true` can opt in. Default off.
    systemProperty("runBenchmarks", System.getProperty("runBenchmarks", "false"))
}

tasks.register<JavaExec>("runRest") {
    dependsOn("syncNortantisWasmResources")
    group = "application"
    description = "Run the Nortantis REST microservice"
    mainClass.set("nortantis.rest.NortantisRestServer")
    classpath = sourceSets.main.get().runtimeClasspath
    jvmArgs = listOf(
        "--enable-native-access=ALL-UNNAMED",
        "-Dfile.encoding=UTF-8",
        "-Djava.awt.headless=true",
        "-Dsun.java2d.d3d=false",
        "-Xmx3g",
    )
}

// Benchmark task with JFR profiling
// Usage: ./gradlew benchmark
// Output: build/profile.jfr (open in JDK Mission Control or IntelliJ)
tasks.register<Test>("benchmark") {
    description = "Run benchmarks with JFR profiling"
    group = "verification"

    // Use the test source set
    testClassesDirs = sourceSets.test.get().output.classesDirs
    classpath = sourceSets.test.get().runtimeClasspath

    useJUnitPlatform()
    forkEvery = 1

    // Run benchmark classes (any class named *Benchmark) under JFR profiling. With no --tests this runs all of them; pass
    // --tests "nortantis.SomeBenchmark" to profile just one (e.g. from IntelliJ). The include must be this broad because Gradle's --tests
    // can only narrow a task's includes, not override them - a narrower include here (e.g. only AwtMapCreatorBenchmark) would make
    // `:benchmark --tests "nortantis.FindClosestCenterBenchmark"` match nothing.
    filter {
        includeTestsMatching("*Benchmark")
        // Don't fail the build when this task is asked (e.g. by IntelliJ as a candidate test task) to run a non-benchmark test it doesn't
        // include. Without this, IntelliJ runs of regular tests fail with "No matching tests found ... in task :benchmark" before the
        // :test task gets a chance to run them.
        isFailOnNoMatchingTests = false
    }

    // Enable the benchmark gate (@EnabledIfSystemProperty(named = "runBenchmarks", matches = "true")).
    systemProperty("runBenchmarks", "true")

    jvmArgs = listOf(
        "-ea",
        "--enable-native-access=ALL-UNNAMED",
        "-Dfile.encoding=UTF-8",
        "-Dsun.java2d.d3d=false",
        "-Xmx4g",
        "--add-opens", "java.base/java.nio=ALL-UNNAMED",
        // JFR profiling - records to build/profile.jfr
        "-XX:StartFlightRecording=filename=build/profile.jfr,settings=profile",
    )

    testLogging {
        events("passed", "skipped", "failed")
        showStandardStreams = true
    }

    doFirst {
        println("Starting benchmark with JFR profiling...")
        println("JFR output will be saved to: build/profile.jfr")
    }

    doLast {
        println("\nBenchmark complete!")
        println("Open build/profile.jfr in JDK Mission Control or IntelliJ to analyze.")
    }
}

sourceSets {
    main {
        java {
            setSrcDirs(listOf("src"))
            include("**/*.java")
            exclude("teavm/**")
        }
        resources {
            setSrcDirs(listOf("src"))
            include("**/*.properties", "**/manifest.txt", "nortantis/rest/editor/**")
            exclude("teavm/**")
        }
    }
    test {
        java {
            setSrcDirs(listOf("test"))
            include("**/*.java")
        }
    }
}

// Generate an asset manifest listing all files under assets/ so that code
// running from a JAR or on Android can enumerate assets without JAR introspection.
tasks.register("generateAssetManifest") {
    val assetsDir = file("assets")
    val outputDir = file("${layout.buildDirectory.get()}/generated-resources/assets")
    val manifestFile = File(outputDir, "manifest.txt")

    inputs.dir(assetsDir)
    outputs.file(manifestFile)

    doLast {
        outputDir.mkdirs()
        val lines = mutableListOf<String>()
        assetsDir.walkTopDown().forEach { f ->
            if (f == assetsDir) return@forEach
            val relative = assetsDir.toPath().relativize(f.toPath()).toString().replace('\\', '/')
            val prefix = "assets/$relative"
            if (f.isDirectory) {
                lines.add("$prefix/\tD")
            } else {
                lines.add("$prefix\tF")
            }
        }
        lines.sort()
        manifestFile.writeText(lines.joinToString("\n") + "\n")
    }
}

sourceSets.main.get().resources.srcDirs("${layout.buildDirectory.get()}/generated-resources")
tasks.processResources { dependsOn("generateAssetManifest") }

// The browser loads the same packaged art resources as the JVM, including in runRest.
tasks.processResources {
    from("assets") { into("assets") }
}

spotless {
    java {
        eclipse().configFile("eclipse-formatter-config.xml")
        cleanthat()
    }
}
