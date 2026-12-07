import UIKit
import Capacitor

class GhostViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(GhostShieldPlugin())
    }
}
