import AuthenticationServices
import Capacitor
import CryptoKit
import UIKit
import WebKit

/// No bar with arrows and a tick over the keyboard: the notebook's own row of buttons is there, and Done is at the top.
class NotebookWebView: WKWebView {
    override var inputAccessoryView: UIView? { nil }

    // The page's own env(safe-area-inset-*) can stay 0 for seconds after launch, with the top bar under the clock. So the page is told (build.js reads --safe-*).
    // From the web view itself: its insets come after its controller's, and change with the keyboard.
    private var told: UIEdgeInsets?
    override func safeAreaInsetsDidChange() {
        super.safeAreaInsetsDidChange()
        let i = safeAreaInsets
        let js = [("top", i.top), ("right", i.right), ("bottom", i.bottom), ("left", i.left)]
            .map { "document.documentElement.style.setProperty('--safe-\($0.0)', '\($0.1)px');" }.joined()
        if told?.top != i.top || told?.left != i.left || told?.right != i.right { // a page still to load (not each time the keyboard moves)
            told = i
            configuration.userContentController.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        evaluateJavaScript(js) // the page that is open
    }
}

/// The page with the notebook in it, and the plugin below.
class NotebookViewController: CAPBridgeViewController {
    override func webView(with frame: CGRect, configuration: WKWebViewConfiguration) -> WKWebView {
        NotebookWebView(frame: frame, configuration: configuration)
    }

    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NotebookPlugin())
        if #available(iOS 17, *) { stayAboveKeyboard() } // (before iOS 17 the page makes room itself: Kb in js/app.js)
    }

    // The page ends at the top of the keyboard. Otherwise iOS slides the whole page up, with its top bar off the screen.
    @available(iOS 17, *)
    private func stayAboveKeyboard() {
        guard let web = webView else { return }
        let box = UIView(frame: web.frame)
        box.backgroundColor = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.149, green: 0.141, blue: 0.129, alpha: 1) : .white } // --panel: seen while the keyboard moves
        view = box
        web.translatesAutoresizingMaskIntoConstraints = false
        box.addSubview(web)
        box.keyboardLayoutGuide.usesBottomSafeArea = false
        NSLayoutConstraint.activate([
            web.topAnchor.constraint(equalTo: box.topAnchor), web.leadingAnchor.constraint(equalTo: box.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: box.trailingAnchor), web.bottomAnchor.constraint(equalTo: box.keyboardLayoutGuide.topAnchor)
        ])
        for name in [UIResponder.keyboardWillShowNotification, UIResponder.keyboardWillHideNotification, UIResponder.keyboardWillChangeFrameNotification, UIResponder.keyboardDidChangeFrameNotification] {
            NotificationCenter.default.removeObserver(web, name: name, object: nil) // the web view would make room a second time
        }
    }

    #if DEBUG
    // A check from outside (app/check.sh): runs the JavaScript in NB_CHECK once a note is open, and writes what it returns to Documents/check.txt.
    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        if let js = ProcessInfo.processInfo.environment["NB_CHECK"] { check(js) }
    }

    private func check(_ js: String) {
        webView?.evaluateJavaScript("!!window.claude && !!document.querySelector('#blocks .blk')") { [weak self] ready, _ in
            guard ready as? Bool == true else { return DispatchQueue.main.asyncAfter(deadline: .now() + 1) { self?.check(js) } }
            self?.webView?.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { result in
                var text = ""
                switch result {
                case .success(let value): text = value as? String ?? "\(value)"
                case .failure(let error): text = "FAILED \((error as NSError).userInfo)"
                }
                let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                try? text.write(to: docs.appendingPathComponent("check.txt"), atomically: true, encoding: .utf8)
            }
        }
    }
    #endif
}

/// What a web view can't do itself. js/web.js calls these.
@objc(NotebookPlugin)
class NotebookPlugin: CAPPlugin, CAPBridgedPlugin, ASWebAuthenticationPresentationContextProviding {
    let identifier = "NotebookPlugin"
    let jsName = "Notebook"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "google", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "googleOut", returnType: CAPPluginReturnPromise)
    ]

    // MARK: Save a file: it arrives in pieces, then the system's Save / Share sheet opens

    @objc func save(_ call: CAPPluginCall) {
        let name = ((call.getString("name") ?? "download") as NSString).lastPathComponent
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("save", isDirectory: true)
        let url = dir.appendingPathComponent(name)
        do {
            guard let data = Data(base64Encoded: call.getString("data") ?? "") else { return call.reject("bad data") }
            if call.getBool("first") ?? true {
                try? FileManager.default.removeItem(at: dir)
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try data.write(to: url)
            } else {
                let file = try FileHandle(forWritingTo: url)
                defer { try? file.close() }
                try file.seekToEnd()
                try file.write(contentsOf: data)
            }
        } catch { return call.reject(error.localizedDescription) }
        guard call.getBool("last") ?? true else { return call.resolve() }
        DispatchQueue.main.async {
            guard let vc = self.bridge?.viewController, let view = vc.view else { return call.reject("no window") }
            let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            sheet.completionWithItemsHandler = { _, done, _, _ in
                call.resolve(["saved": done])
            }
            sheet.popoverPresentationController?.sourceView = view // (an iPad needs a place to show it from)
            sheet.popoverPresentationController?.sourceRect = CGRect(x: view.bounds.midX, y: view.safeAreaInsets.top + 44, width: 1, height: 1)
            (vc.presentedViewController ?? vc).present(sheet, animated: true)
        }
    }

    // MARK: Print, or save as PDF from the print sheet

    @objc func print(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let web = self.bridge?.webView else { return call.reject("no page") }
            let printer = UIPrintInteractionController.shared
            let info = UIPrintInfo.printInfo()
            info.jobName = "Lecture Notebook"
            printer.printInfo = info
            printer.printFormatter = web.viewPrintFormatter()
            let done: UIPrintInteractionController.CompletionHandler = { _, _, _ in call.resolve() }
            if UIDevice.current.userInterfaceIdiom == .pad {
                printer.present(from: CGRect(x: web.bounds.midX, y: web.safeAreaInsets.top + 44, width: 1, height: 1), in: web, animated: true, completionHandler: done)
            } else {
                printer.present(animated: true, completionHandler: done)
            }
        }
    }

    // MARK: Google sign-in (OAuth for installed apps, with PKCE). The lasting token stays in the Keychain; the page gets one that lives an hour

    private var session: ASWebAuthenticationSession?

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        bridge?.viewController?.view.window ?? ASPresentationAnchor()
    }

    @objc func google(_ call: CAPPluginCall) {
        guard let id = call.getString("clientId"), let scope = call.getString("scope"), !id.isEmpty else { return call.reject("no client") }
        let ask = call.getBool("ask") ?? false
        guard let lasting = Keychain.read() else {
            return ask ? signIn(id, scope, call) : call.reject("Sign in", "SIGN_IN")
        }
        token(["client_id": id, "grant_type": "refresh_token", "refresh_token": lasting]) { answer, refused in
            if let answer = answer { return call.resolve(answer) }
            guard refused else { return call.reject("Offline", "OFFLINE") }
            Keychain.write(nil) // (access was taken back at Google)
            if ask { self.signIn(id, scope, call) } else { call.reject("Sign in", "SIGN_IN") }
        }
    }

    @objc func googleOut(_ call: CAPPluginCall) {
        if let lasting = Keychain.read(), let url = URL(string: "https://oauth2.googleapis.com/revoke") {
            URLSession.shared.dataTask(with: form(url, ["token": lasting])).resume()
        }
        Keychain.write(nil)
        call.resolve()
    }

    private func signIn(_ id: String, _ scope: String, _ call: CAPPluginCall) {
        let scheme = id.split(separator: ".").reversed().joined(separator: ".") // com.googleusercontent.apps.1234-abc
        let back = scheme + ":/oauth2redirect"
        let verifier = random(), state = random()
        var url = URLComponents(string: "https://accounts.google.com/o/oauth2/v2/auth")!
        url.queryItems = [
            "client_id": id, "redirect_uri": back, "response_type": "code", "scope": scope, "state": state,
            "code_challenge": base64url(Data(SHA256.hash(data: Data(verifier.utf8)))), "code_challenge_method": "S256"
        ].map { URLQueryItem(name: $0.key, value: $0.value) }
        DispatchQueue.main.async {
            let session = ASWebAuthenticationSession(url: url.url!, callbackURLScheme: scheme) { answer, _ in
                self.session = nil
                let items = answer.flatMap { URLComponents(url: $0, resolvingAgainstBaseURL: false)?.queryItems } ?? []
                let value = { (name: String) in items.first { $0.name == name }?.value }
                guard value("state") == state, let code = value("code") else { return call.reject("Not granted", "NOT_GRANTED") }
                self.token(["client_id": id, "grant_type": "authorization_code", "code": code, "code_verifier": verifier, "redirect_uri": back]) { answer, refused in
                    if let answer = answer { call.resolve(answer) } else { call.reject("No token", refused ? "NOT_GRANTED" : "OFFLINE") }
                }
            }
            session.presentationContextProvider = self
            self.session = session
            if !session.start() { self.session = nil; call.reject("Not granted", "NOT_GRANTED") }
        }
    }

    /// done(answer, refused): refused = Google said no; neither = Google wasn't reached.
    private func token(_ fields: [String: String], done: @escaping (_ answer: [String: Any]?, _ refused: Bool) -> Void) {
        URLSession.shared.dataTask(with: form(URL(string: "https://oauth2.googleapis.com/token")!, fields)) { data, response, _ in
            let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
            guard let access = json["access_token"] as? String else {
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                return done(nil, status == 400 || status == 401)
            }
            if let lasting = json["refresh_token"] as? String { Keychain.write(lasting) }
            done(["token": access, "expires": json["expires_in"] as? Int ?? 3600], false)
        }.resume()
    }

    private func form(_ url: URL, _ fields: [String: String]) -> URLRequest {
        var safe = CharacterSet.alphanumerics
        safe.insert(charactersIn: "-._~")
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = fields.map { $0.key + "=" + ($0.value.addingPercentEncoding(withAllowedCharacters: safe) ?? "") }.joined(separator: "&").data(using: .utf8)
        return request
    }

    private func random() -> String { base64url(Data((0..<32).map { _ in UInt8.random(in: 0...255) })) }

    private func base64url(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}

/// One secret: Google's lasting token.
private enum Keychain {
    private static let item: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "google", kSecAttrAccount as String: "refresh"]

    static func read() -> String? {
        var out: AnyObject?
        let query = item.merging([kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]) { $1 }
        guard SecItemCopyMatching(query as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func write(_ value: String?) {
        SecItemDelete(item as CFDictionary)
        guard let value = value else { return }
        let new = item.merging([kSecValueData as String: Data(value.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 }
        SecItemAdd(new as CFDictionary, nil)
    }
}
