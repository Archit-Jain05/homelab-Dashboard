package `in`.architjain.homelab

import android.content.Context
import android.hardware.fingerprint.FingerprintManager
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyPermanentlyInvalidatedException
import android.security.keystore.KeyProperties
import android.security.keystore.UserNotAuthenticatedException
import android.util.Base64
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/**
 * This phone's own key for unlocking the terminal (pi/userd.py keeps the public half). The private half stays in the phone's
 * security chip, which signs only in the few seconds after the owner's fingerprint, face or PIN (asked for by lock.dart).
 */
object DeviceKey {
    private const val NAME = "homelab_terminal"
    private const val SECONDS = 15

    private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

    /** A reader with at least one finger enrolled. The old class, because it is the only one that says "fingerprint" and not "some biometric". */
    @Suppress("DEPRECATION", "MissingPermission")
    private fun able(c: Context) = c.getSystemService(FingerprintManager::class.java)?.let { it.isHardwareDetected && it.hasEnrolledFingerprints() } == true

    fun onMethod(context: Context, call: MethodCall, result: MethodChannel.Result) {
        try {
            when (call.method) {
                "able" -> result.success(able(context))
                "make" -> result.success(make())
                "sign" -> result.success(sign(call.arguments as String))
                "drop" -> { store().deleteEntry(NAME); result.success(null) }
                else -> result.notImplemented()
            }
        } catch (e: UserNotAuthenticatedException) {
            result.error("owner", "The fingerprint was not recognised", null)
        } catch (e: KeyPermanentlyInvalidatedException) {
            result.error("gone", "The phone's screen lock changed", null)
        } catch (e: Exception) { // no screen lock set, or a phone without the hardware
            result.error("none", "This phone can't keep a fingerprint key. Set a screen lock first.", null)
        }
    }

    /** A new key (replacing an older one); returns its public half. */
    private fun make(): String {
        val spec = KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .setUserAuthenticationRequired(true)
        if (Build.VERSION.SDK_INT >= 30) spec.setUserAuthenticationParameters(SECONDS, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
        else @Suppress("DEPRECATION") spec.setUserAuthenticationValidityDurationSeconds(SECONDS)
        val pair = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").apply { initialize(spec.build()) }.generateKeyPair()
        return Base64.encodeToString(pair.public.encoded, Base64.NO_WRAP)
    }

    private fun sign(challenge: String): String {
        val key = store().getKey(NAME, null) as? PrivateKey ?: throw KeyPermanentlyInvalidatedException()
        val signature = Signature.getInstance("SHA256withECDSA")
        signature.initSign(key)
        signature.update("homelab-unlock:$challenge".toByteArray())
        return Base64.encodeToString(signature.sign(), Base64.NO_WRAP)
    }
}
