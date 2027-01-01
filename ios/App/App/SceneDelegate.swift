import UIKit
import WebKit
import Capacitor

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var privacyCover: UIView?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        // UIKit normally creates the bridge from Main.storyboard. Keep a single web view.
        let appWindow = window ?? UIWindow(windowScene: windowScene)
        if appWindow.rootViewController == nil {
            appWindow.rootViewController = CAPBridgeViewController()
        }
        window = appWindow
        appWindow.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        guard let window, privacyCover == nil else { return }
        let bridge = window.rootViewController as? CAPBridgeViewController
        bridge?.webView?.pauseAllMediaPlayback(completionHandler: nil)

        // Cover the frame before UIKit takes its app-switcher snapshot.
        let cover = UILabel(frame: window.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = UIColor(red: 11/255, green: 16/255, blue: 20/255, alpha: 1)
        cover.textColor = .white
        cover.font = .preferredFont(forTextStyle: .headline)
        cover.textAlignment = .center
        cover.text = "DinkScope"
        window.addSubview(cover)
        privacyCover = cover
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        privacyCover?.removeFromSuperview()
        privacyCover = nil
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
