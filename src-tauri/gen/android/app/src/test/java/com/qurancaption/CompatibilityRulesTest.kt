package com.qurancaption

import com.fasterxml.jackson.databind.ObjectMapper
import java.security.KeyPairGenerator
import java.security.Signature
import java.util.Base64
import org.junit.Assert.*
import org.junit.Test

class CompatibilityRulesTest {
    private val base = CompatibilityRules.parse(java.io.File("src/main/res/raw/android_compatibility.json").readText())
    private val profile = DeviceProfile("2201123G", 35, "cupid", "Xiaomi", "arm64-v8a", 7424,
        4001010, listOf("Adreno 730" to "Vendor 42", "GL" to "Vendor 22"))

    /** Un brouillon minimal conforme au contrat de publication de l'API. */
    private fun rule(id: String, actions: String, priority: Int = 0, match: String = "{}",
        enabled: Boolean = true, rollout: Int = 100, expires: Long = 1000) =
        """{"id":"$id","priority":$priority,"reason":"Qualité","enabled":$enabled,"rollout":$rollout,
            "expiresAt":$expires,"match":$match,"actions":$actions}"""

    /** Le catalogue distant est toujours une nouvelle version complète. */
    private fun body(vararg rules: String) =
        """{"schema":1,"version":8,"rules":[${rules.joinToString(",")}]}"""

    /** Combine version Android, code de l'application, modèle, matériel et pilote. */
    @Test
    fun hardwareScopeAndCohorts() {
        val match = """{"manufacturers":["xiaomi"],"models":["2201123g"],"devices":["Cupid"],
            "abis":["ARM64-v8a"],"sdkMin":35,"sdkMax":35,"ramMinMb":7000,"ramMaxMb":8000,
            "appMin":4001010,"appMax":4001010,"gpus":["ADRENO"],"drivers":["42"]}"""
        val json = body(rule("match", """{"effects":false}""", match = match, rollout = 25))
        val rules = CompatibilityRules.parse(json)
        for (bucket in 0..99) {
            val value = CompatibilityRules.resolve(base, rules, profile, bucket, 999)
            assertEquals(bucket < 25, value.actions["effects"] == false)
            assertEquals(8, value.version)
        }
        assertTrue(CompatibilityRules.resolve(base, rules, profile, 0, 1000).ids.isEmpty())
        for (p in listOf(profile.copy(sdk = 36), profile.copy(app = 4001011), profile.copy(ramMb = 0),
            profile.copy(abi = "x86"), profile.copy(device = "cupidx"), profile.copy(model = "2201123"),
            profile.copy(manufacturer = "unknown"), profile.copy(adapters = emptyList()),
            profile.copy(adapters = listOf("Adreno" to "Vendor 22", "GL" to "Vendor 42")))) {
            assertTrue(CompatibilityRules.resolve(base, rules, p, 0, 0).ids.isEmpty())
        }
    }

    /** Le dernier réglage gagne uniquement sur la propriété concernée. */
    @Test
    fun priorityAndIndependentFlags() {
        val rules = CompatibilityRules.parse(body(
            rule("b", """{"previewPercent":80,"hardwareEncode":false}""", 100),
            rule("a", """{"previewPercent":60,"allowGles":false}""", 100),
            rule("z", """{"previewPercent":50,"hardwareDecode":true}""", 99),
            rule("off", """{"previewPercent":25}""", 999, enabled = false)))
        val result = CompatibilityRules.resolve(base, rules, profile, 80, 5)
        assertEquals(listOf("z", "a", "b"), result.ids)
        assertEquals(mapOf("previewPercent" to 80, "hardwareEncode" to false,
            "hardwareDecode" to true, "allowGles" to false), result.actions)
    }

    /** Les incompatibilités fatales survivent même à une désactivation distante. */
    @Test
    fun protectedDriverAndRollbacks() {
        val remote = CompatibilityRules.parse(body(
            rule("powervr-a04e", """{"basic":false}""", enabled = false),
            rule("override", """{"allowGles":true,"allowVulkan":false}"""),
            rule("webview-t509", """{"mode":0}""", enabled = false, rollout = 10)))
        val basic = CompatibilityRules.resolve(base, remote, DeviceProfile("SM-A042F", 34), 0, 0)
        assertTrue(basic.basic)
        assertTrue("powervr-a04e" in basic.ids)
        assertEquals(false, basic.actions["allowGles"])
        assertNotEquals(false, basic.actions["allowVulkan"])
        val tablet = DeviceProfile("SM-T509", 31)
        assertEquals(0, CompatibilityRules.resolve(base, remote, tablet, 9, 0).mode)
        assertEquals(2, CompatibilityRules.resolve(base, remote, tablet, 10, 0).mode)
        assertEquals(2, CompatibilityRules.resolve(base, null, tablet, 9, 0).mode)
    }

    /** Un seul champ invalide interdit la publication locale de tout le catalogue. */
    @Test
    fun invalidDocuments() {
        val entry = rule("safe", """{"effects":false}""")
        for (text in listOf(body(entry, entry), body(entry).replace("schema", "unexpected"),
            body(entry) + "{}", body(entry).replace("false", "\"false\""),
            body(rule("r", """{"allowGles":false,"allowVulkan":false}""")),
            body(rule("r", """{"previewPercent":24}""")), body(rule("r", """{"previewFps":3.5}""")),
            body(rule("r", """{"script":"none"}""")), body(rule("r", "{}")),
            body(rule("r", """{"basic":true}""", match = """{"sdkMin":30,"sdkMax":29}""")))) {
            assertThrows(Exception::class.java) { CompatibilityRules.parse(text) }
        }
    }

    /** La signature porte sur les octets UTF-8 exacts, y compris les caractères non ASCII. */
    @Test
    fun authenticEnvelopeOnly() {
        val key = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair()
        val payload = body(rule("sdk", """{"mode":0}"""))
        val signer = Signature.getInstance("SHA256withRSA")
        signer.initSign(key.private)
        signer.update(payload.toByteArray())
        val envelope = ObjectMapper().writeValueAsString(mapOf("payload" to payload,
            "signature" to Base64.getEncoder().encodeToString(signer.sign())))
        val decode: (String) -> ByteArray = Base64.getDecoder()::decode
        assertEquals(8, CompatibilityRules.verified(envelope, key.public.encoded, decode)["version"].asInt())
        assertThrows(Exception::class.java) {
            CompatibilityRules.verified(envelope.replace("Qualité", "Test"), key.public.encoded, decode)
        }
        assertThrows(Exception::class.java) {
            CompatibilityRules.verified(" ".repeat(CompatibilityRules.LIMIT + 1), key.public.encoded, decode)
        }
    }
}
