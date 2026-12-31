package com.qurancaption

import com.qurancaption.androidmedia.ExportTransfer
import java.io.ByteArrayOutputStream
import java.util.concurrent.CompletableFuture
import org.junit.Assert.*
import org.junit.Test

class ExportTransferTest {
    /** Une copie plus longue que le délai reste valide tant que le fournisseur écrit. */
    @Test(timeout = 5000)
    fun activeCopyRenewsTimeout() {
        val transfer = ExportTransfer(500)
        val timeout = CompletableFuture.supplyAsync { transfer.timedOut() }
        val bytes = ByteArray(16) { it.toByte() }
        val output = object : ByteArrayOutputStream() {
            /** Simule un fournisseur lent qui accepte un octet à chaque écriture. */
            override fun write(buffer: ByteArray, offset: Int, length: Int) {
                Thread.sleep(50)
                super.write(buffer, offset, length)
            }
        }
        transfer.copy(bytes.inputStream(), output, 1)
        assertTrue(transfer.finish())
        assertFalse(timeout.get())
        assertArrayEquals(bytes, output.toByteArray())
    }

    /** L'écriture débloquée après expiration ne peut ni continuer la copie ni annoncer un succès. */
    @Test
    fun lateWriteStopsCopy() {
        val transfer = ExportTransfer(0)
        val output = object : ByteArrayOutputStream() {
            /** Déclenche l'expiration pendant la première écriture. */
            override fun write(buffer: ByteArray, offset: Int, length: Int) {
                assertTrue(transfer.timedOut())
                super.write(buffer, offset, length)
            }
        }
        assertThrows(IllegalStateException::class.java) {
            transfer.copy(byteArrayOf(1, 2).inputStream(), output, 1)
        }
        assertEquals(1, output.size())
        assertFalse(transfer.finish())
    }

    /** L'expiration d'une requête sans écriture exclut sa réponse tardive. */
    @Test
    fun lateProviderResponseIsIgnored() {
        val transfer = ExportTransfer(0)
        assertTrue(transfer.timedOut())
        assertFalse(transfer.finish())
        assertThrows(IllegalStateException::class.java) { transfer.progress() }
    }

    /** Le minuteur peut nettoyer une écriture bloquée sans attendre son retour. */
    @Test
    fun cleanupIsExclusiveEvenAfterLateCreation() {
        for (late in listOf(false, true)) {
            var deletions = 0
            val transfer = ExportTransfer(0)
            if (!late) transfer.created { deletions++ }
            assertTrue(transfer.timedOut())
            transfer.discard()
            if (late) assertThrows(IllegalStateException::class.java) {
                transfer.created { deletions++ }
            }
            transfer.discard()
            transfer.discard()
            assertEquals(1, deletions)
        }
    }

    /** Le délai ne peut pas rejeter un document que le fournisseur vient de fermer. */
    @Test
    fun publishedDocumentWins() {
        val transfer = ExportTransfer(60_000)
        transfer.progress()
        assertTrue(transfer.finish())
        assertFalse(transfer.timedOut())
        assertFalse(transfer.finish())
    }
}
