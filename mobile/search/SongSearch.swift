import WebKit

class SongBridgeController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(SongSearch())
    }
}

@objc(SongSearch)
public class SongSearch: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SongSearch"
    public let jsName = "SongSearch"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise)]

    @objc func open(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let parent = self.bridge?.viewController, parent.presentedViewController == nil,
                  let sources = call.getArray("sources") as? [[String:String]], !sources.isEmpty else {
                call.reject("Search unavailable")
                return
            }
            let screen = SongBrowser()
            screen.sources = sources
            screen.index = call.getInt("index") ?? 0
            screen.query.text = call.getString("query")
            screen.complete = { result in call.resolve(result) }
            screen.modalPresentationStyle = .fullScreen
            parent.present(screen, animated:true)
        }
    }
}

private final class SongBrowser: UIViewController, WKNavigationDelegate, UITextFieldDelegate {
    var sources = [[String:String]]()
    var index = 0
    var complete: (([String:Any]) -> Void)?
    let query = UITextField()
    private let address = UILabel()
    private let tabs = UIStackView()
    private let strip = UIScrollView()
    private let accent = UIColor(red:1, green:0.53, blue:0.31, alpha:1)
    private let page: WKWebView = {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        return WKWebView(frame:.zero, configuration:config)
    }()

    private func button(_ title:String, _ action:@escaping () -> Void) -> UIButton {
        var style = UIButton.Configuration.filled()
        style.title = title
        style.baseForegroundColor = .white
        style.baseBackgroundColor = .secondarySystemBackground
        style.cornerStyle = .medium
        style.contentInsets = NSDirectionalEdgeInsets(top:7,leading:10,bottom:7,trailing:10)
        let button = UIButton(configuration:style, primaryAction:UIAction { _ in action() })
        button.setContentCompressionResistancePriority(.required, for:.horizontal)
        button.heightAnchor.constraint(greaterThanOrEqualToConstant:44).isActive = true
        return button
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        overrideUserInterfaceStyle = .dark
        view.backgroundColor = .black
        let back = button("Back") { [weak self] in
            guard let self = self else {return}
            if self.page.canGoBack { self.page.goBack() } else { self.finish("close") }
        }
        let close = button("Close") { [weak self] in self?.finish("close") }
        query.placeholder = "Song or artist"
        query.borderStyle = .roundedRect
        query.returnKeyType = .search
        query.delegate = self
        query.setContentCompressionResistancePriority(.defaultLow, for:.horizontal)
        let top = UIStackView(arrangedSubviews:[back, query, close])
        top.spacing = 5
        tabs.spacing = 5
        for (i, source) in sources.enumerated() {
            tabs.addArrangedSubview(button(source["name"] ?? "") { [weak self] in self?.search(i) })
        }
        strip.addSubview(tabs)
        tabs.translatesAutoresizingMaskIntoConstraints = false
        strip.showsHorizontalScrollIndicator = false
        address.font = .systemFont(ofSize:12)
        address.textColor = .lightGray
        let paste = button("Paste lyrics") { [weak self] in self?.finish("paste") }
        paste.configuration?.baseForegroundColor = accent
        let retry = button("Browser") { [weak self] in self?.finish("browser") }
        retry.accessibilityLabel = "Retry this search in a browser tab"
        let info = UIStackView(arrangedSubviews:[address,retry,paste])
        info.spacing = 4
        let header = UIStackView(arrangedSubviews:[top,strip,info])
        header.axis = .vertical
        header.spacing = 5
        let take = button("Import") { [weak self] in self?.finish("import") }
        take.configuration?.baseBackgroundColor = accent
        take.configuration?.baseForegroundColor = .black
        take.accessibilityLabel = "Import copied chart from clipboard"
        page.navigationDelegate = self
        for item in [header, page, take] as [UIView] {
            view.addSubview(item)
            item.translatesAutoresizingMaskIntoConstraints = false
        }
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            header.topAnchor.constraint(equalTo:safe.topAnchor,constant:5),
            header.leadingAnchor.constraint(equalTo:safe.leadingAnchor,constant:6),
            header.trailingAnchor.constraint(equalTo:safe.trailingAnchor,constant:-6),
            strip.heightAnchor.constraint(equalToConstant:44),
            tabs.topAnchor.constraint(equalTo:strip.contentLayoutGuide.topAnchor),
            tabs.bottomAnchor.constraint(equalTo:strip.contentLayoutGuide.bottomAnchor),
            tabs.leadingAnchor.constraint(equalTo:strip.contentLayoutGuide.leadingAnchor),
            tabs.trailingAnchor.constraint(equalTo:strip.contentLayoutGuide.trailingAnchor),
            page.topAnchor.constraint(equalTo:header.bottomAnchor,constant:5),
            page.leadingAnchor.constraint(equalTo:safe.leadingAnchor),
            page.trailingAnchor.constraint(equalTo:safe.trailingAnchor),
            page.bottomAnchor.constraint(equalTo:safe.bottomAnchor),
            take.trailingAnchor.constraint(equalTo:safe.trailingAnchor,constant:-14),
            take.bottomAnchor.constraint(equalTo:safe.bottomAnchor,constant:-24),
            take.widthAnchor.constraint(equalToConstant:96),
            take.heightAnchor.constraint(equalToConstant:52)
        ])
        search(index)
    }
    func textFieldShouldReturn(_ textField:UITextField) -> Bool { search(index); return true }
    private func finish(_ action:String) {
        let result:[String:Any] = ["action":action, "index":index, "query":query.text ?? ""]
        page.stopLoading()
        let callback = complete
        complete = nil
        dismiss(animated:true) { callback?(result) }
    }
    private func search(_ i:Int) {
        guard sources.indices.contains(i), let prefix = sources[i]["prefix"],
              let term = query.text?.trimmingCharacters(in:.whitespacesAndNewlines), !term.isEmpty,
              let encoded = term.addingPercentEncoding(withAllowedCharacters:.alphanumerics),
              let url = URL(string:prefix + encoded) else { address.text = "Enter a title or artist"; return }
        query.resignFirstResponder()
        index = i
        for (n,item) in tabs.arrangedSubviews.enumerated() {
            (item as? UIButton)?.configuration?.baseForegroundColor = n == i ? accent : .white
        }
        view.layoutIfNeeded()
        strip.scrollRectToVisible(tabs.arrangedSubviews[i].frame,animated:false)
        address.text = "Searching…"
        page.load(URLRequest(url:url))
    }
    func webView(_ webView:WKWebView, decidePolicyFor action:WKNavigationAction, decisionHandler:@escaping (WKNavigationActionPolicy)->Void) {
        if action.targetFrame?.isMainFrame == false { decisionHandler(.allow); return }
        guard let url = action.request.url, url.scheme == "https", let host = url.host, url.user == nil, url.port == nil,
              ["ultimate-guitar.com","genius.com","arkjuander.com","worshipchords.com"].contains(where:{host == $0 || host.hasSuffix("." + $0)}) ||
                (host == "www.google.com" && url.path == "/search") else {
            address.text = "Link outside song sources"
            decisionHandler(.cancel)
            return
        }
        address.text = host + url.path
        decisionHandler(.allow)
    }
    func webView(_ webView:WKWebView, didFailProvisionalNavigation navigation:WKNavigation!, withError error:Error) {
        if (error as NSError).code != NSURLErrorCancelled { address.text = "Page unavailable · try another source" }
    }
}
