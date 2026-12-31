package com.qurancaption

import com.fasterxml.jackson.databind.DeserializationFeature
import com.fasterxml.jackson.databind.JsonNode
import com.fasterxml.jackson.databind.ObjectMapper
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec

/** Données du système et des adaptateurs effectivement ouverts, sans identifiant matériel. */
internal data class DeviceProfile(
    val model: String, val sdk: Int, val device: String = "", val manufacturer: String = "",
    val abi: String = "", val ramMb: Int = 0, val app: Int = 0,
    val adapters: List<Pair<String, String>> = emptyList()
)

/** Contrat partagé avec le tableau de bord. Aucun nom de classe ou de méthode n'est interprété. */
internal object CompatibilityRules {
    const val LIMIT = 256 * 1024
    private val json by lazy {
        ObjectMapper().enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(DeserializationFeature.FAIL_ON_READING_DUP_TREE_KEY)
    }
    private val lists = setOf("manufacturers", "models", "devices", "abis", "gpus", "drivers")
    private val ranges = listOf("sdkMin" to "sdkMax", "ramMinMb" to "ramMaxMb", "appMin" to "appMax")
    private val flags = setOf("basic", "allowVulkan", "allowGles", "effects", "environment",
        "motion", "webviewHardware", "hardwareEncode", "h265Hardware", "hardwareDecode")
    private val bounds = mapOf("mode" to 0..2, "decoderBudgetMb" to 32..384,
        "previewFps" to 10..60, "previewPercent" to 25..100)
    private val id = Regex("[A-Za-z0-9_-]{1,64}")

    /** Refuse les champs hors contrat, y compris dans les objets imbriqués. */
    private fun JsonNode.only(keys: Set<String>) {
        require(isObject && fieldNames().asSequence().all { it in keys })
    }

    /** Refuse les chaînes numériques, les flottants et les entiers hors limites. */
    private fun JsonNode.number(range: IntRange = 0..Int.MAX_VALUE): Int {
        require(isInt && intValue() in range)
        return intValue()
    }

    /** Vérifie d'abord les octets UTF-8 originaux, jamais une resérialisation. */
    fun verified(envelope: String, publicKey: ByteArray, decode: (String) -> ByteArray): JsonNode {
        require(envelope.toByteArray().size <= LIMIT)
        val root = json.readTree(envelope)
        root.only(setOf("payload", "signature"))
        val payload = requireNotNull(root.path("payload").textValue())
        val key = KeyFactory.getInstance("RSA").generatePublic(X509EncodedKeySpec(publicKey))
        val verifier = Signature.getInstance("SHA256withRSA")
        verifier.initVerify(key)
        verifier.update(payload.toByteArray())
        require(verifier.verify(decode(requireNotNull(root.path("signature").textValue()))))
        return parse(payload).also { require(it["version"].intValue() > 0) }
    }

    /** Valide aussi les règles qui ne concernent pas ce téléphone avant de remplacer le cache. */
    fun parse(text: String): JsonNode {
        val root = json.readTree(text)
        root.only(setOf("schema", "version", "rules"))
        root.path("schema").number(1..1)
        root.path("version").number()
        val rules = root.path("rules")
        require(rules.isArray && rules.size() <= 200)
        val ids = mutableSetOf<String>()
        for (rule in rules) {
            rule.only(setOf("id", "enabled", "priority", "rollout", "reason", "expiresAt", "match", "actions"))
            val name = requireNotNull(rule.path("id").textValue())
            require(id.matches(name) && ids.add(name) && rule.path("enabled").isBoolean)
            require(requireNotNull(rule.path("reason").textValue()).length <= 240)
            rule.path("priority").number(0..1000)
            rule.path("rollout").number(0..100)
            rule["expiresAt"]?.let { require(it.isIntegralNumber && it.canConvertToLong() && it.longValue() >= 0) }
            val match = rule.path("match")
            match.only(lists + ranges.flatMap { it.toList() })
            for ((low, high) in ranges) {
                require((match[low]?.number() ?: 0) <= (match[high]?.number() ?: Int.MAX_VALUE))
            }
            for (key in lists) match[key]?.let { items ->
                require(items.isArray && items.size() in 1..50 && items.all {
                    it.isTextual && it.textValue().trim().length in 1..160
                })
            }
            val actions = rule.path("actions")
            actions.only(flags + bounds.keys)
            require(actions.size() > 0)
            for (key in flags) require(!actions.has(key) || actions[key].isBoolean)
            for ((key, range) in bounds) actions[key]?.number(range)
            require(actions.path("allowVulkan").asBoolean(true) || actions.path("allowGles").asBoolean(true))
        }
        return root
    }

    /** Un GPU et son pilote doivent appartenir au même adaptateur. */
    private fun matches(m: JsonNode, p: DeviceProfile): Boolean {
        /** Les modèles sont exacts. Le pilote et le GPU incluent souvent un suffixe constructeur. */
        fun accepts(key: String, value: String, contains: Boolean = false): Boolean =
            m[key]?.any {
                val wanted = it.textValue().trim()
                if (contains) value.contains(wanted, true) else wanted.equals(value, true)
            } ?: true
        if (!accepts("manufacturers", p.manufacturer) || !accepts("models", p.model) ||
            !accepts("devices", p.device) || !accepts("abis", p.abi)) return false
        if ((m.has("gpus") || m.has("drivers")) && p.adapters.none { (name, driver) ->
            accepts("gpus", name, true) && accepts("drivers", driver, true)
        }) return false
        return ranges.zip(listOf(p.sdk, p.ramMb, p.app)).all { (range, value) ->
            val (min, max) = range
            (!m.has(min) && !m.has(max)) || (value > 0 &&
                value in m.path(min).asInt(0)..m.path(max).asInt(Int.MAX_VALUE))
        }
    }

    /** Résout les paramètres séparément. Une règle ciblée hors cohorte ne désarme pas le socle. */
    fun resolve(bundled: JsonNode, remote: JsonNode?, profile: DeviceProfile, bucket: Int, now: Long): Result {
        /** Conserve les règles actives sur cette installation, dans un ordre reproductible. */
        fun selected(source: JsonNode?): List<JsonNode> = source?.get("rules")?.filter {
            bucket < it["rollout"].intValue() && now < it.path("expiresAt").asLong(Long.MAX_VALUE) &&
                matches(it["match"], profile)
        }?.sortedWith(compareBy({ it["priority"].intValue() }, { it["id"].textValue() })) ?: emptyList()
        val local = selected(bundled)
        val overrides = selected(remote)
        val replaced = overrides.map { it["id"].textValue() }.toSet()
        val active = (local.filterNot { it["id"].textValue() in replaced } + overrides)
            .filter { it["enabled"].booleanValue() }
        val values = mutableMapOf<String, Any>()
        for (rule in active) {
            rule["actions"].properties().forEach { (key, value) ->
                values[key] = if (value.isBoolean) value.booleanValue() else value.intValue()
            }
        }
        // Un conflit entre deux règles ne doit jamais couper les deux moteurs ni réactiver un pilote fatal.
        val guards = local.filter { it["enabled"].asBoolean() && it["actions"].path("basic").asBoolean() }
        if (values["basic"] == true || guards.isNotEmpty()) {
            values["basic"] = true
            values["allowGles"] = false
        }
        if (values["allowGles"] == false && values["allowVulkan"] == false) values["allowVulkan"] = true
        val ids = active.map { it["id"].textValue() }.toMutableSet()
        guards.forEach { ids.add(it["id"].textValue()) }
        return Result(values, ids.toList(), remote?.get("version")?.intValue() ?: 0)
    }

    /** Conserve les origines à des fins de diagnostic sans mémoriser le choix de l'utilisateur ici. */
    data class Result(val actions: Map<String, Any>, val ids: List<String>, val version: Int) {
        val mode: Int get() = actions["mode"] as? Int ?: 0
        val basic: Boolean get() = actions["basic"] == true
    }
}
