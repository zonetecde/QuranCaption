# Inventaire des catalogues au 13 décembre 2026

Référence `d29d4f291` pour les anciens fournisseurs.

## Choix pour les 15 éditions locales

Le [bilan des ressources](quran-resources.md) décrit le stockage. Le catalogue commun comprend 91
éditions dans 62 codes de langue ou d’écriture. Les 78 éditions du
[catalogue QuranEnc](https://quranenc.com/api/v1/translations/list/) sont accessibles directement.
Les 13 autres sont sur [l’API Quran Caption](https://api.qurancaption.com/translations).

Les nombres ci-dessous comparent les textes par référence, sur 6 236 versets. Pour repérer les
variantes, une deuxième comparaison retient uniquement les lettres après décomposition Unicode NFKD
et passage en minuscules. Cette opération est réservée à l’audit. Elle ne modifie aucun texte
proposé et ne prouve pas l’équivalence d’une révision.

| Ancienne édition                           | Décision et motifs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Saheeh International, deuxième fichier QUL | QuranEnc `english_saheeh`, Noor International. 4 623 correspondances exactes et 6 236 après normalisation. Notes et ponctuation de l’édition publiée conservées.                                                                                                                                                                                                                                                                                                                                       |
| Bubenheim et Elyas                         | QuranEnc `german_bubenheim`. 6 226 correspondances exactes, 6 234 après normalisation. Les différences de lettres concernent le nom en 12:6 et le début de la sourate 26, où le fichier local donnait la Basmala pour 26:1.                                                                                                                                                                                                                                                                            |
| Muhammad Hamidullah                        | QC `fr-hamidullah-tanzil`, [Tanzil](https://tanzil.net/trans/), 18 juillet 2011. Le fichier antérieur référençait QuranEnc v1.0.0 avec des corrections locales. La v1.0.2 hors catalogue donne 5 244 correspondances exactes et 6 232 après normalisation. Elle reprend le passage de 6:42 en 6:24 et diffère en 35:11, 35:29 et 44:37. La copie de Tanzil distingue les deux passages et contient les trois corrections. Elle a sa propre typographie. Aucun correctif appliqué au texte de QuranEnc. |
| Mustafa Khattab                            | QC `en-mustafakhattab`, The Clear Quran, Allah Edition. Pas d’équivalent identifié chez QuranEnc.                                                                                                                                                                                                                                                                                                                                                                                                      |
| Saheeh International, GlobalQuran          | QC `en-saheehinternational`. 2 458 versets identiques à QuranEnc et 5 071 après normalisation. Cette révision reste distincte.                                                                                                                                                                                                                                                                                                                                                                         |
| Mufti Taqi Usmani                          | QC `urd-muftitaqiusmani-roman`. Ourdou romanisé.                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Muhammad Junagarhi et Muhammad Kazim       | QC `urd-muhammadjunagar1`. Écriture latine distincte du texte en alphabet arabo-persan de QuranEnc.                                                                                                                                                                                                                                                                                                                                                                                                    |
| Assane Sylla                               | QC `wolof`. Pas d’édition wolof dans la liste QuranEnc.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Sani Umar Rijiyar Lemo                     | QC `hau-saniumarijiyarlemo`. Le catalogue haoussa QuranEnc crédite un autre auteur.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Quran Lalithasaram                         | QC `mal-quranlalithasaram`. Karakunnu et Vanidas, distincts des traducteurs de l’édition malayalam de QuranEnc.                                                                                                                                                                                                                                                                                                                                                                                        |
| Hamza Roberto Piccardo                     | QC `it-piccardo`. Pas d’édition italienne dans la liste QuranEnc.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Sofian S. Siregar                          | QC `nl-siregar`. Seulement 30 correspondances après normalisation avec l’édition néerlandaise Rowwad.                                                                                                                                                                                                                                                                                                                                                                                                  |
| Samir El Hayek                             | QC `pt-elhayek`. L’édition portugaise de QuranEnc est celle de Helmi Nasr.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Muhammad Isa García                        | QC `es-garcia-tanzil`. Une correspondance exacte et 5 851 après normalisation avec `spanish_garcia`. Les deux révisions sont identifiées séparément.                                                                                                                                                                                                                                                                                                                                                   |
| Tafsir As-Saadi                            | QC `ara-tafsir-al-saadi`. [Source intégrale de Tafsir Center](https://huggingface.co/datasets/tafsircenter/tafsir-mcp-data/tree/dbbfa77518a724a10e72d8d7fd48d2d36a50fa9e). En 16:64, la note éditoriale de la source indique l’absence de commentaire.                                                                                                                                                                                                                                                 |

## Risques de perte et ordre de reprise proposé

Les 126 lignes Quran.com et les 296 lignes Fawaz Ahmed ci-dessous sont les anciennes entrées
distantes, hors fichiers locaux. Elles se recoupent entre fournisseurs et incluent des commentaires,
translittérations et variantes d’écriture. Le tri des éditions distantes porte sur leurs
métadonnées. Une édition déjà couverte par un autre fournisseur peut tout de même présenter des
différences textuelles. Aucune reprise en masse de ces deux catalogues.

1. **Rétablir en priorité les langues absentes.** Russe de Kuliev (45, `rus-elmirkuliev`), malais de
   Basmeih (39, `msa-abdullahmuhamma`), coréen de Choi (219, `kor-hamidchoi`), ukrainien de
   Yaqubovic (217, `ukr-drmikhailoyaqub`), polonais de Bielawski (42, `pol-jozefabielawski`), divehi
   (86, 840) et népalais (108). Pour le chinois traditionnel, comparer la graphie de `zho-majian1`
   avec celle des deux éditions chinoises de QuranEnc.
2. **Rechercher les originales des éditions distinctives de Quran.com.** Bridges de Fadel Soliman
   (149), Bayan-ul-Quran d’Israr Ahmad (158), Maududi en ourdou romanisé (831), italien d’Othman
   al-Sharif (209) et néerlandais de Malak Faris Abdalsalaam (235). Aucun équivalent explicite dans
   les métadonnées de la nouvelle liste. La traduction libre Speech et une traduction officielle
   sont des usages distincts.
3. **Vérifier les autres grands recoupements entre anciens fournisseurs.** Abdel Haleem (85,
   `eng-abdelhaleem`), Pickthall (19, `eng-mohammedmarmadu`), Yusuf Ali (22, `eng-abdullahyusufal`
   et `eng-yusufaliorig`), Jalandhari (234, `urd-fatehmuhammadja`) et Diyanet (77,
   `tur-diyanetisleri` et `tur-diyanetisleri1`). Comparer les révisions avant de retenir un texte
   par édition.
4. **Candidats repérés uniquement dans l’ancienne liste Fawaz Ahmed.** Le catalan de Youssef
   Lyoussi, l’afrikaans d’Imam A. Baker, l’aceh de Mahjiddin Jusuf, les quatre éditions birmanes et
   le français de Shahnaz Saidi Benbetka. Rechercher une source éditoriale avec ponctuation et
   signes d’origine avant tout import. Écarter les copies anonymes ou sans provenance vérifiable.

Les autres lacunes linguistiques à examiner incluent l’amazigh, le bulgare, le tchèque, le finnois,
le norvégien, le kazakh, le tatar, le sindhi, le marathi et le dari. Avant chaque reprise, contrôler
la provenance, les droits, la version, les notes et les références. Ne pas déduire une identité
d’édition du seul nom d’auteur.

## QuranEnc

| Identifiant           | Langue | Édition / auteur                                                    |
| --------------------- | ------ | ------------------------------------------------------------------- |
| english_rwwad         | en     | English Translation - Rowwad Translation Center                     |
| english_saheeh        | en     | English Translation - Noor International Center                     |
| english_hilali_khan   | en     | English Translation - Hilali and Khan                               |
| french_rashid         | fr     | French Translation - Rachid Maach                                   |
| french_montada        | fr     | French translation - Noor International Center                      |
| spanish_garcia        | es     | Spanish Translation - Isa Garcia                                    |
| spanish_montada_eu    | es     | Spanish Translation - Noor International Center                     |
| spanish_montada_latin | es     | Spanish Translation (Latin American) - issued by Noor International |
| portuguese_nasr       | pt     | Portuguese Translation - Helmi Nasr                                 |
| german_rwwad          | de     | German Translation - Rowwad Translation Center                      |
| german_bubenheim      | de     | German Translation - Frank Bubenheim                                |
| romanian_project      | ro     | Romanian Translation - Islam4ro.com                                 |
| dutch_center          | nl     | Dutch Translation - Rowwad Translation Center                       |
| swedish_rwwad         | sv     | Swedish Translation - Rowad Translation                             |
| turkish_rwwad         | tr     | Turkish Translation - Rowwad Translation Center                     |
| turkish_shaban        | tr     | Turkish Translation - Shaaban British                               |
| turkish_shahin        | tr     | Turkish Translation - Dr. Ali Ozek and others                       |
| azeri_musayev         | az     | Azerbaijani Translation - Ali Khan Musayev                          |
| georgian_rwwad        | ka     | Georgian Translation                                                |
| macedonian_group      | mk     | Macedonian Translation - a group of Macedonian scholars             |
| albanian_rwwad        | sq     | Albanian Translation - Rowwad Translation Center                    |
| albanian_nahi         | sq     | Albanian Translation - Hassan Nahi                                  |
| bosnian_rwwad         | bs     | Bosnian Translation - Rowwad Translation Centre                     |
| bosnian_mihanovich    | bs     | Bosnian Translation - Muhammad Mahanovic                            |
| serbian_rwwad         | sr     | Serbian Translation - Rowwad Translation Center                     |
| croatian_rwwad        | hr     | Croatian Translation - Rowwad Translation Center                    |
| lithuanian_rwwad      | lt     | Lithuanian Translation - Rowwad Translation Center                  |
| uzbek_rwwad           | uz     | Uzbek Translation - Rowwad Translation Center                       |
| uzbek_mansour         | uz     | Uzbek Translation - Alaauddin Mansour                               |
| tajik_arifi           | tg     | Tajiki Translation - Rowwad Translation Center                      |
| kyrgyz_hakimov        | ky     | Kyrgyz Translation - Shamsuddin Hakimov                             |
| indonesian_sabiq      | id     | Indonesian Translation - Sabiq Company                              |
| indonesian_affairs    | id     | Indonesian Translation - Ministry of Religious Affairs              |
| indonesian_complex    | id     | Indonesian Translation - The Complex                                |
| tagalog_rwwad         | tl     | Filipino Translation (Tagalog) - Rowwad Translation Center          |
| bisayan_rwwad         | ceb    | Filipino Translation (Bisayan) - Rowwad Translation Center          |
| maguindanao_rwwad     | mdh    | Filipino Translation (Maguindanaon) - Rowwad Translation Center     |
| chinese_suliman       | zh     | Chinese Translation - Muhammad Suleiman                             |
| chinese_makin         | zh     | Chinese Translation - Muhammad Makeen                               |
| uyghur_saleh          | ug     | Uyghur Translation - Muhammad Saleh                                 |
| japanese_saeedsato    | ja     | Japanese Translation - Saeed Sato                                   |
| vietnamese_rwwad      | vi     | Vietnamese Translation - Rowwad Translation Center                  |
| thai_rwwad            | th     | Thai Translation - Rowwad Translation Center                        |
| khmer_rwwad           | km     | Khmer Translation - Rowwad Translation Center                       |
| khmer_cambodia        | km     | Khmer Translation - Islamic Community Development Association       |
| persian_ih            | fa     | Persian Translation - Rowwad Translation Center                     |
| kurdish_bamoki        | ku     | Kurdish Translation - Muhammad Salih Bamoki                         |
| pashto_rwwad          | ps     | Pashto Translation - Rowwad Translation Center                      |
| urdu_junagarhi        | ur     | Urdu Translation - Muhammad Junagarhi                               |
| hindi_omari           | hi     | Hindi Translation - Azizul Haq Al-Omari                             |
| bengali_rwwad         | bn     | Bengali Translation - Rowwad Translation Center                     |
| telugu_muhammad       | te     | Telugu Translation - Abdurrahim ibn Muhammad                        |
| gujarati_omari        | gu     | Gujarati Translation - Rabella Al-Omari                             |
| malayalam_kunhi       | ml     | Malayalam Translation - Abdul Hamid Haidar and Kunhi Muhammad       |
| kannada_hamza         | kn     | Kannada Translation - Hamza Butur                                   |
| assamese_rafeeq       | as     | Assamese Translation - Rafiqul Islam Habibur-Rahman                 |
| punjabi_arif          | pa     | Punjabi Translation - Arif Haleem                                   |
| tamil_omar_brief      | ta     | Tamil Translation - Omar Sharif - Abridged Version                  |
| tamil_omar            | ta     | Tamil Translation - Omar Sharif                                     |
| tamil_baqavi          | ta     | Tamil Translation - Abdulhamid Baqawi                               |
| sinhalese_mahir       | si     | Sinhalese Translation - Rowwad Translation Center                   |
| swahili_rwwad         | sw     | Swahili Translation - Rowad Translation Center                      |
| swahili_barawani      | sw     | Swahili Translation - Ali Mohsin Al-Barwani                         |
| somali_yacob          | so     | Somali Translation - Abdullah Hasan Yaqoub                          |
| amharic_zain          | am     | Amharic Translation - Africa Academy                                |
| amharic_sadiq         | am     | Amharic Translation - Muhammad Sadiq                                |
| yoruba_mikail         | yo     | Yoruba Translation - Abu Rahimah Mikael                             |
| hausa_gummi           | ha     | Hausa Translation - Abu Bakr Jumi                                   |
| oromo_rwwad           | om     | Oromo Translation - Rowwad Translation Center                       |
| oromo_ababor          | om     | Oromo Translation - Gali Ababor                                     |
| afar_hamza            | aa     | Afar Translation - Mahmoud Abdulqader Hamza                         |
| ankobambara_dayyan    | nqo    | N'ko Translation - Baba Mamadi                                      |
| kinyarwanda_assoc     | rw     | Kinyarwanda Translation - Rwanda Muslim Association                 |
| ikirundi_gehiti       | rn     | Kirundi Translation - Yusuf Gahiti                                  |
| moore_rwwad           | mos    | Moore Translation - Rowwad Translation Center                       |
| asante_harun          | ak     | Akan Translation (Asante) - Harun Ismail                            |
| fulani_rwwad          | ff     | Fulani Translation - Rowwad Translation Center                      |
| lingala_zakaria       | ln     | Lingala Translation - Mohammed Balangogo                            |

## Quran.com

| Identifiant | Langue                     | Édition / auteur                                                                                                |
| ----------- | -------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 85          | english                    | M.A.S. Abdel Haleem / Abdul Haleem                                                                              |
| 149         | english                    | Fadel Soliman, Bridges’ translation / Fadel Soliman                                                             |
| 84          | english                    | T. Usmani / Mufti Taqi Usmani                                                                                   |
| 95          | english                    | A. Maududi (Tafhim commentary) / Sayyid Abul Ala Maududi                                                        |
| 78          | russian                    | Ministry of Awqaf, Egypt / Ministry of Awqaf, Egypt                                                             |
| 19          | english                    | M. Pickthall / Mohammed Marmaduke William Pickthall                                                             |
| 79          | russian                    | Abu Adel / Abu Adel                                                                                             |
| 80          | malayalam                  | Muhammad Karakunnu and Vanidas Elayavoor / Muhammad Karakunnu and Vanidas Elayavoor                             |
| 81          | kurdish                    | Burhan Muhammad-Amin / Burhan Muhammad-Amin                                                                     |
| 83          | spanish                    | Sheikh Isa Garcia / Sheikh Isa Garcia                                                                           |
| 86          | divehi, dhivehi, maldivian | Office of the president of Maldives / Office of the president of Maldives                                       |
| 76          | uighur, uyghur             | Muhammad Saleh / Muhammad Saleh                                                                                 |
| 75          | azeri                      | Alikhan Musayev / Alikhan Musayev                                                                               |
| 22          | english                    | A. Yusuf Ali / Abdullah Yusuf Ali                                                                               |
| 20          | english                    | Saheeh International / Saheeh International                                                                     |
| 203         | english                    | Al-Hilali & Khan / Muhammad Taqi-ud-Din al-Hilali & Muhammad Muhsin Khan                                        |
| 234         | urdu                       | Fatah Muhammad Jalandhari / Fatah Muhammad Jalandhari                                                           |
| 57          | english                    | Transliteration / Transliteration                                                                               |
| 54          | urdu                       | Maulana Muhammad Junagarhi / Maulana Muhammad Junagarhi                                                         |
| 156         | urdu                       | Fe Zilal al-Qur'an / Sayyid Ibrahim Qutb                                                                        |
| 151         | urdu                       | Shaykh al-Hind Mahmud al-Hasan(with Tafsir E Usmani) / Shaykh al-Hind Mahmud al-Hasan                           |
| 158         | urdu                       | Bayan-ul-Quran / Dr. Israr Ahmad                                                                                |
| 97          | urdu                       | Tafheem e Qur'an - Syed Abu Ali Maududi / Syed Abu Ali Maududi                                                  |
| 136         | french                     | Montada Islamic Foundation / Montada Islamic Foundation                                                         |
| 135         | persian                    | IslamHouse.com / IslamHouse.com                                                                                 |
| 139         | tajik                      | Khawaja Mirof & Khawaja Mir / Khawaja Mirof & Khawaja Mir                                                       |
| 35          | japanese                   | Ryoichi Mita / Ryoichi Mita                                                                                     |
| 134         | indonesian                 | King Fahad Quran Complex / King Fahad Quran Complex                                                             |
| 153         | italian                    | Hamza Roberto Piccardo / Hamza Roberto Piccardo                                                                 |
| 161         | bengali                    | Taisirul Quran / Tawheed Publication                                                                            |
| 163         | bengali                    | Sheikh Mujibur Rahman / Darussalaam Publication                                                                 |
| 162         | bengali                    | Rawai Al-bayan / Bayaan Foundation                                                                              |
| 210         | turkish                    | Dar Al-Salam Center / Dar Al-Salam Center                                                                       |
| 211         | tagalog                    | Dar Al-Salam Center / Dar Al-Salam Center                                                                       |
| 217         | ukrainian                  | Dr. Mikhailo Yaqubovic / Dr. Mikhailo Yaqubovic                                                                 |
| 229         | tamil                      | Sheikh Omar Sharif bin Abdul Salam / Sheikh Omar Sharif bin Abdul Salam                                         |
| 55          | uzbek                      | Muhammad Sodiq Muhammad Yusuf (Latin) / Muhammad Sodiq Muhammad Yusuf                                           |
| 143         | kurdish                    | Muhammad Saleh Bamoki / Muhammad Saleh Bamoki                                                                   |
| 141         | indonesian                 | The Sabiq Company / The Sabiq company                                                                           |
| 140         | spanish                    | Montada Islamic Foundation / Montada Islamic Foundation                                                         |
| 214         | bosnian                    | Dar Al-Salam Center / Dar Al-Salam Center                                                                       |
| 227         | telugu                     | Maulana Abder-Rahim ibn Muhammad / Maulana Abder-Rahim ibn Muhammad                                             |
| 226         | marathi                    | Muhammad Shafi’i Ansari / Muhammad Shafi’i Ansari                                                               |
| 233         | hebrew                     | Dar Al-Salam Center / Dar Al-Salam Center                                                                       |
| 225         | gujarati                   | Rabila Al-Umry / Rabila Al-Umry                                                                                 |
| 224         | malayalam                  | Abdul-Hamid Haidar & Kanhi Muhammad / Abdul-Hamid Haidar & Kanhi Muhammad                                       |
| 232         | ganda                      | African Development Foundation / African Development Foundation                                                 |
| 235         | dutch                      | Malak Faris Abdalsalaam / Malak Faris Abdalsalaam                                                               |
| 231         | swahili                    | Dr. Abdullah Muhammad Abu Bakr and Sheikh Nasir Khamis / Dr. Abdullah Muhammad Abu Bakr and Sheikh Nasir Khamis |
| 230         | thai                       | Society of Institutes and Universities / Society of Institutes and Universities                                 |
| 223         | tajik                      | Pioneers of Translation Center / Pioneers of Translation Center                                                 |
| 222         | kazakh                     | Khalifa Altay / Khalifa Altay                                                                                   |
| 220         | vietnamese                 | Ruwwad Center / Translation Pioneers Center                                                                     |
| 144         | Dutch                      | Sofian S. Siregar / Sofian S. Siregar                                                                           |
| 88          | albanian                   | Hasan Efendi Nahi / Hasan Efendi Nahi                                                                           |
| 87          | amharic                    | Sadiq and Sani / Sadiq and Sani                                                                                 |
| 50          | tamil                      | Jan Trust Foundation / Jan Trust Foundation                                                                     |
| 49          | swahili                    | Ali Muhsin Al-Barwani / Ali Muhsin Al-Barwani                                                                   |
| 48          | swedish                    | Knut Bernström / Knut Bernström                                                                                 |
| 128         | central khmer              | Cambodian Muslim Community Development / Cambodian Muslim Community Development                                 |
| 45          | russian                    | Russian Translation ( Elmir Kuliev ) / Elmir Kuliev                                                             |
| 77          | turkish                    | Turkish Translation(Diyanet) / Diyanet Isleri                                                                   |
| 39          | malay                      | Abdullah Muhammad Basmeih / Abdullah Muhammad Basmeih                                                           |
| 36          | korean                     | Korean / Korean                                                                                                 |
| 30          | finnish                    | Finnish / Finnish                                                                                               |
| 26          | czech                      | Czech / Czech                                                                                                   |
| 103         | portuguese                 | Helmi Nasr / Helmi Nasr                                                                                         |
| 74          | tajik                      | Tajik / AbdolMohammad Ayati                                                                                     |
| 23          | azeri                      | Azerbaijani / Azerbaijani                                                                                       |
| 101         | uzbek                      | Alauddin Mansour / Alauddin Mansour                                                                             |
| 53          | tatar                      | Tatar / Tatar                                                                                                   |
| 47          | albanian                   | Albanian / Albanian                                                                                             |
| 44          | Romanian                   | Grigore / George Grigore                                                                                        |
| 42          | polish                     | Józef Bielawski / Józef Bielawski                                                                               |
| 41          | norwegian                  | Norwegian / Norwegian                                                                                           |
| 237         | Bulgarian                  | Tzvetan Theophanov / Tzvetan Theophanov                                                                         |
| 106         | chechen                    | Magomed Magomedov / Magomed Magomedov                                                                           |
| 236         | Amazigh                    | Ramdane At Mansour / Ramdane At Mansour                                                                         |
| 238         | Sindhi                     | Taj Mehmood Amroti / Taj Mehmood Amroti                                                                         |
| 125         | yoruba                     | Shaykh Abu Rahimah Mikael Aykyuni / Shaykh Abu Rahimah Mikael Aykyuni                                           |
| 124         | turkish                    | Muslim Shahin / Muslim Shahin                                                                                   |
| 46          | somali                     | Mahmud Muhammad Abduh / Mahmud Muhammad Abduh                                                                   |
| 113         | kazakh                     | Khalifah Altai / Khalifah Altai                                                                                 |
| 112         | turkish                    | Shaban Britch / Shaban Britch                                                                                   |
| 38          | maranao                    | Maranao / Maranao                                                                                               |
| 89          | albanian                   | Albanian Translation / Sherif Ahmeti                                                                            |
| 56          | chinese                    | Chinese Translation (Simplified) - Ma Jain / Ma Jian                                                            |
| 32          | hausa                      | Hausa Translation(Abubakar Gumi) / Abubakar Mahmoud Gumi                                                        |
| 108         | nepali                     | Ahl Al-Hadith Central Society of Nepal / Ahl Al-Hadith Central Society of Nepal                                 |
| 37          | malayalam                  | Malayalam Translation(Abdul Hameed and Kunhi) / Cheriyamundam Abdul Hameed and Kunhi Mohammed Parappoor         |
| 43          | portuguese                 | Portuguese Translation( Samir ) / Samir El-Hayek                                                                |
| 51          | thai                       | Thai Translatio (King Fahad Quran Complex) / King Fahad Quran Complex                                           |
| 111         | oromo                      | Ghali Apapur Apaghuna / Ghali Apapur Apaghuna                                                                   |
| 115         | hausa                      | Abubakar Mahmood Jummi / Abubakar Mahmood Jummi                                                                 |
| 31          | french                     | Muhammad Hamidullah / Muhammad Hamidullah                                                                       |
| 29          | persian                    | Hussein Taji Kal Dari / Hussein Taji Kal Dari                                                                   |
| 208         | german                     | Abu Reda Muhammad ibn Ahmad / Abu Reda Muhammad ibn Ahmad                                                       |
| 209         | italian                    | Othman al-Sharif / Othman al-Sharif                                                                             |
| 133         | tamil                      | Abdul Hameed Baqavi / Abdul Hameed Baqavi                                                                       |
| 25          | bosnian                    | Muhamed Mehanović / Muhamed Mehanović                                                                           |
| 221         | vietnamese                 | Hasan Abdul-Karim / Hasan Abdul-Karim                                                                           |
| 219         | korean                     | Hamed Choi / Hamed Choi                                                                                         |
| 52          | turkish                    | Elmalili Hamdi Yazir / Elmalili Hamdi Yazir                                                                     |
| 213         | bengali                    | Dr. Abu Bakr Muhammad Zakaria / Dr. Abu Bakr Muhammad Zakaria                                                   |
| 199         | spanish                    | Noor International Center / Noor International Center                                                           |
| 218         | japanese                   | Saeed Sato / Saeed Sato                                                                                         |
| 228         | sinhala, sinhalese         | Ruwwad Center / Translation Pioneers Center                                                                     |
| 126         | bosnian                    | Besim Korkut / Besim Korkut                                                                                     |
| 122         | hindi                      | Maulana Azizul Haque al-Umari / Maulana Azizul Haque al-Umari                                                   |
| 120         | assamese                   | Shaykh Rafeequl Islam Habibur-Rahman / Shaykh Rafeequl Islam Habibur-Rahman                                     |
| 127         | uzbek                      | Muhammad Sodik Muhammad Yusuf / Muhammad Sodik Muhammad Yusuf                                                   |
| 118         | pashto                     | Zakaria Abulsalam / Zakaria Abulsalam                                                                           |
| 109         | chinese                    | Muhammad Makin / Muhammad Makin                                                                                 |
| 27          | german                     | Frank Bubenheim and Nadeem / Frank Bubenheim and Nadeem                                                         |
| 33          | indonesian                 | Indonesian Islamic Affairs Ministry / Unknown                                                                   |
| 831         | urdu                       | Abul Ala Maududi(Roman Urdu) / Abul Ala Maududi                                                                 |
| 819         | urdu                       | Maulana Wahiduddin Khan / Maulana Wahiduddin Khan                                                               |
| 771         | kannada                    | Kannada Translation / Kannada Translation                                                                       |
| 785         | dari                       | Mawlawi Muhammad Anwar Badkhashani / Mawlawi Muhammad Anwar Badkhashani                                         |
| 840         | divehi                     | Abu Bakr Ibrahim Ali (Bakurube) / Abu Bakr Ibrahim Ali                                                          |
| 795         | bambara                    | Suliman Kanti / Suliman Kanti                                                                                   |
| 779         | french                     | Rashid Maash / Rashid Maash                                                                                     |
| 782         | romanian                   | Islamic and Cultural League / Islamic and Cultural League                                                       |
| 796         | bambara                    | Baba Mamady Jani / Baba Mamady Jani                                                                             |
| 798         | yau,yuw                    | Abdul Hamid Silika / Abdul Hamid Silika                                                                         |
| 774         | kinyarwanda                | The Rwanda Muslims Association team / The Rwanda Muslims Association team                                       |

## Fawaz Ahmed

| Identifiant          | Langue               | Édition / auteur                                                                                                                                                                   |
| -------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ace-tgkhmahjiddinju  | Achinese             | Tgk. H. Mahjiddin Jusuf                                                                                                                                                            |
| aar-sheikhmahmoudab  | Afar                 | Sheikh Mahmoud Abdel Qader Hamz And Group Of Scholars                                                                                                                              |
| afr-imammabaker      | Afrikaans            | Imam M. A. Baker                                                                                                                                                                   |
| sqi-fetimehdiu       | Albanian             | Feti Mehdiu                                                                                                                                                                        |
| sqi-hasanefendinahi  | Albanian             | Hasan Efendi Nahi                                                                                                                                                                  |
| sqi-hassannahi       | Albanian             | Hassan Nahi                                                                                                                                                                        |
| sqi-sherifahmeti     | Albanian             | Sherif Ahmeti                                                                                                                                                                      |
| sqi-unknown          | Albanian             | Sherif Ahmeti                                                                                                                                                                      |
| amh-muhammedsadiqan  | Amharic              | Muhammed Sadiq And Muhammed Sani Habib                                                                                                                                             |
| ara-jalaladdinalmah  | Arabic               | Jalal Ad Din Al Mahalli And Jalal Ad Din As Suyuti                                                                                                                                 |
| ara-kingfahadquranc  | Arabic               | King Fahad Quran Complex                                                                                                                                                           |
| ara-quranacademy     | Arabic               | Quran Academy                                                                                                                                                                      |
| ara-quranbazzi       | Arabic               | Quran Bazzi                                                                                                                                                                        |
| ara-qurandoori       | Arabic               | Quran Doori                                                                                                                                                                        |
| ara-qurandoorinonun  | Arabic               | Quran Doori Non Unicode                                                                                                                                                            |
| ara-quranindopak     | Arabic               | Quran Indopak                                                                                                                                                                      |
| ara-qurankhaledhosn  | Arabic               | Quran Khaled Hosney                                                                                                                                                                |
| ara-qurannastaleeqn  | Arabic               | Quran Nastaleeq Non Unicode                                                                                                                                                        |
| ara-quranphoneticst  | Arabic               | Quran Phonetics Transliteration                                                                                                                                                    |
| ara-quranqaloon      | Arabic               | Quran Qaloon                                                                                                                                                                       |
| ara-quranqumbul      | Arabic               | Quran Qumbul                                                                                                                                                                       |
| ara-quranshouba      | Arabic               | Quran Shouba                                                                                                                                                                       |
| ara-quransimple      | Arabic               | Quran Simple                                                                                                                                                                       |
| ara-quransoosi       | Arabic               | Quran Soosi                                                                                                                                                                        |
| ara-quransoosinonun  | Arabic               | Quran Soosi Non Unicode                                                                                                                                                            |
| ara-quranuthmanienc  | Arabic               | Quran Uthmani Enc                                                                                                                                                                  |
| ara-quranuthmanihaf  | Arabic               | Quran Uthmani Hafs                                                                                                                                                                 |
| ara-quranuthmanihaf1 | Arabic               | Quran Uthmani Hafs No Diacritics                                                                                                                                                   |
| ara-quranwarsh       | Arabic               | Quran Warsh                                                                                                                                                                        |
| ara-sirajtafseer     | Arabic               | Siraj Tafseer                                                                                                                                                                      |
| ara-sirajtafseernod  | Arabic               | Siraj Tafseer No Diacritics                                                                                                                                                        |
| asm-shaykhrafeequli  | Assamese             | Shaykh Rafeequl Islam Habibur Rahman                                                                                                                                               |
| aze-alikhanmusayev   | Azerbaijani          | Alikhan Musayev                                                                                                                                                                    |
| aze-khanmusayev      | Azerbaijani          | Khan Musayev                                                                                                                                                                       |
| aze-vasimmammadaliy  | Azerbaijani          | Vasim Mammadaliyev And Ziya Bunyadov                                                                                                                                               |
| bam-deenmuhammad     | Bambara              | Deen Muhammad                                                                                                                                                                      |
| bam-fodisulimankant  | Bambara              | Fodi Suliman Kanti                                                                                                                                                                 |
| bam-karamobabamamad  | Bambara              | Karamo Baba Mamadi Jani                                                                                                                                                            |
| ben-abubakrzakaria   | Bengali              | Abu Bakr Zakaria                                                                                                                                                                   |
| ben-muhiuddinkhan    | Bengali              | Muhiuddin Khan                                                                                                                                                                     |
| ben-zohurulhoque     | Bengali              | Zohurul Hoque                                                                                                                                                                      |
| ber-ramdaneatmansou  | Berber               | Ramdane At Mansour                                                                                                                                                                 |
| bos-besimkorkut      | Bosnian              | Besim Korkut                                                                                                                                                                       |
| bos-korkut           | Bosnian              | Korkut                                                                                                                                                                             |
| bos-muhamedmehanovi  | Bosnian              | Muhamed Mehanovic                                                                                                                                                                  |
| bos-mustafamlivo     | Bosnian              | Mustafa Mlivo                                                                                                                                                                      |
| bos-transliterim     | Bosnian              | Transliterim                                                                                                                                                                       |
| bos-wwwislamhouseco  | Bosnian              | Www.islamhouse.com                                                                                                                                                                 |
| bul-tzvetantheophan  | Bulgarian            | Tzvetan Theophanov                                                                                                                                                                 |
| mya-alinuyin         | Burmese              | Alin U Yin                                                                                                                                                                         |
| mya-basein           | Burmese              | Ba Sein                                                                                                                                                                            |
| mya-ghazimohammadha  | Burmese              | Ghazi Mohammad Hashim                                                                                                                                                              |
| mya-hashimtinmyint   | Burmese              | Hashim Tin Myint                                                                                                                                                                   |
| cat-yousseflyoussi   | Catalan              | Youssef Lyoussi                                                                                                                                                                    |
| nya-alhajiyusufmuha  | Chichewa             | Al Haji Yusuf Muhammad Kanyamula                                                                                                                                                   |
| nya-khaledibrahimbe  | Chichewa             | Khaled Ibrahim Betala                                                                                                                                                              |
| zho-majian           | Chinese(simplified)  | Ma Jian                                                                                                                                                                            |
| zho-mazhonggang      | Chinese(simplified)  | Ma Zhong Gang                                                                                                                                                                      |
| zho-muhammadmakin    | Chinese(simplified)  | Muhammad Makin                                                                                                                                                                     |
| zho-anonymousgroupo  | Chinese(traditional) | Anonymous Group Of Translators                                                                                                                                                     |
| zho-majian1          | Chinese(traditional) | Ma Jian                                                                                                                                                                            |
| hrv-unknown          | Croatian             | Unknown                                                                                                                                                                            |
| ces-arnykl           | Czech                | A. R. Nykl                                                                                                                                                                         |
| ces-hadiabdollahian  | Czech                | Hadi Abdollahian                                                                                                                                                                   |
| ces-prekladihrbek    | Czech                | Preklad I. Hrbek                                                                                                                                                                   |
| dag-muhammadbabaght  | Dagbani              | Muhammad Baba Ghtobo                                                                                                                                                               |
| dan-hadiabdollahian  | Danish               | Hadi Abdollahian                                                                                                                                                                   |
| dan-vandetaal        | Danish               | Van De Taal                                                                                                                                                                        |
| prs-mawlawimuhammad  | Dari                 | Mawlawi Muhammad Anwar Badkhashani                                                                                                                                                 |
| div-officeofthepres  | Divehi               | Office Of The President Of Maldives                                                                                                                                                |
| nld-fredleemhuis     | Dutch                | Fred Leemhuis                                                                                                                                                                      |
| nld-salomokeyzer     | Dutch                | Salomo Keyzer                                                                                                                                                                      |
| nld-unknown          | Dutch                | Van De Taal                                                                                                                                                                        |
| eng-abdelhaleem      | English              | Abdel Haleem                                                                                                                                                                       |
| eng-abdulhye         | English              | Abdul Hye                                                                                                                                                                          |
| eng-abdullahyusufal  | English              | Abdullah Yusuf Ali                                                                                                                                                                 |
| eng-abdulmajiddarya  | English              | Abdul Majid Daryabadi                                                                                                                                                              |
| eng-abulalamaududi   | English              | Abul Ala Maududi                                                                                                                                                                   |
| eng-ahmedali         | English              | Ahmed Ali                                                                                                                                                                          |
| eng-aishabewley      | English              | Aisha Bewley                                                                                                                                                                       |
| eng-ajarberry        | English              | A. J. Arberry                                                                                                                                                                      |
| eng-albilalmuhammad  | English              | Al Bilal Muhammad Et Al                                                                                                                                                            |
| eng-alibakhtiarinej  | English              | Ali Bakhtiari Nejad                                                                                                                                                                |
| eng-aliquliqarai     | English              | Ali Quli Qarai                                                                                                                                                                     |
| eng-aliquliqarai1    | English              | Ali Quli Qarai                                                                                                                                                                     |
| eng-aliunal          | English              | Ali Unal                                                                                                                                                                           |
| eng-almuntakhabfita  | English              | Almuntakhab Fi Tafsir Alquran Alkarim                                                                                                                                              |
| eng-drkamalomar      | English              | Dr Kamal Omar                                                                                                                                                                      |
| eng-drlalehbakhtiar  | English              | Dr Laleh Bakhtiar                                                                                                                                                                  |
| eng-drmunirmunshey   | English              | Dr Munir Munshey                                                                                                                                                                   |
| eng-edwardhenrypalm  | English              | Edward Henry Palmer                                                                                                                                                                |
| eng-farookmalik      | English              | Farook Malik                                                                                                                                                                       |
| eng-georgesale       | English              | George Sale                                                                                                                                                                        |
| eng-hamidsaziz       | English              | Hamid S Aziz                                                                                                                                                                       |
| eng-johnmedowsrodwe  | English              | John Medows Rodwell                                                                                                                                                                |
| eng-literal          | English              | Literal                                                                                                                                                                            |
| eng-maududi          | English              | Maududi                                                                                                                                                                            |
| eng-miraneesorigina  | English              | Mir Anees Original                                                                                                                                                                 |
| eng-miraneesuddin    | English              | Mir Aneesuddin                                                                                                                                                                     |
| eng-mohammadhabibsh  | English              | Mohammad Habib Shakir                                                                                                                                                              |
| eng-mohammadshafi    | English              | Mohammad Shafi                                                                                                                                                                     |
| eng-mohammedmarmadu  | English              | Mohammed Marmaduke William Pickthall                                                                                                                                               |
| eng-muftitaqiusmani  | English              | Mufti Taqi Usmani                                                                                                                                                                  |
| eng-muhammadasad     | English              | Muhammad Asad                                                                                                                                                                      |
| eng-muhammadmahmoud  | English              | Muhammad Mahmoud Ghali                                                                                                                                                             |
| eng-muhammadsarwar   | English              | Muhammad Sarwar                                                                                                                                                                    |
| eng-muhammadtaqiudd  | English              | Muhammad Taqi Ud Din Al Hilali And Muhammad Muhsin Khan                                                                                                                            |
| eng-muhammadtaqiusm  | English              | Muhammad Taqi Usmani                                                                                                                                                               |
| eng-njdawood         | English              | N J Dawood                                                                                                                                                                         |
| eng-rowwadtranslati  | English              | Rowwad Translation Center                                                                                                                                                          |
| eng-safikaskas       | English              | Safi Kaskas                                                                                                                                                                        |
| eng-safiurrahmanalm  | English              | Safi Ur Rahman Al Mubarakpuri                                                                                                                                                      |
| eng-shabbirahmed     | English              | Shabbir Ahmed                                                                                                                                                                      |
| eng-syedvickarahame  | English              | Syed Vickar Ahamed                                                                                                                                                                 |
| eng-talalaitaninewt  | English              | Talal A Itani New Translation                                                                                                                                                      |
| eng-talalitani       | English              | Talal Itani                                                                                                                                                                        |
| eng-tbirving         | English              | Tbirving                                                                                                                                                                           |
| eng-themonotheistgr  | English              | The Monotheist Group Edition                                                                                                                                                       |
| eng-themonotheistgr1 | English              | The Monotheist Group Edition                                                                                                                                                       |
| eng-thestudyquran    | English              | The Study Quran                                                                                                                                                                    |
| eng-ummmuhammad      | English              | Umm Muhammad                                                                                                                                                                       |
| eng-wahiduddinkhan   | English              | Wahiduddin Khan                                                                                                                                                                    |
| eng-yusufaliorig     | English              | Yusuf Ali Orig                                                                                                                                                                     |
| epo-hadiabdollahian  | Esperanto            | Hadi Abdollahian                                                                                                                                                                   |
| fil-abdullatifeduar  | Filipino             | Abdullatif Eduardo M. Arceo                                                                                                                                                        |
| fil-wwwislamhouseco  | Filipino             | Www.islamhouse.com                                                                                                                                                                 |
| fin-unknown          | Finnish              | Unknown                                                                                                                                                                            |
| fra-islamicfoundati  | French               | Islamic Foundation                                                                                                                                                                 |
| fra-rashidmaash      | French               | Rashid Maash                                                                                                                                                                       |
| fra-shahnazsaidiben  | French               | Shahnaz Saidi Benbetka                                                                                                                                                             |
| ful-rowadtranslatio  | Fulah                | Rowad Translation Center And Islamhouse                                                                                                                                            |
| lug-fareeqmusa       | Ganda                | Fareeq Musa                                                                                                                                                                        |
| deu-aburidamuhammad  | German               | Abu Rida Muhammad Ibn Ahmad Ibn Rassoul                                                                                                                                            |
| deu-adeltheodorkhou  | German               | Adel Theodor Khoury                                                                                                                                                                |
| deu-amirzaidan       | German               | Amir Zaidan                                                                                                                                                                        |
| guj-rabilaalomari    | Gujarati             | Rabila Al Omari                                                                                                                                                                    |
| hau-abubakarmahmood  | Hausa                | Abubakar Mahmood Jummi                                                                                                                                                             |
| hau-abubakarmahmoud  | Hausa                | Abubakar Mahmoud Gumi                                                                                                                                                              |
| heb-darusalamhousei  | Hebrew               | Darusalam House In Jerusalem                                                                                                                                                       |
| heb-unknown          | Hebrew               | Unknown                                                                                                                                                                            |
| hin-maulanaazizulha  | Hindi                | Maulana Azizul Haque Al Umari                                                                                                                                                      |
| hin-muhammadfarooqk  | Hindi                | Muhammad Farooq Khan And Muhammad Ahmed                                                                                                                                            |
| hin-suhelfarooqkhan  | Hindi                | Suhel Farooq Khan And Saifur Rahman Nadwi                                                                                                                                          |
| hun-drahmedabdelrah  | Hungarian            | Dr. Ahmed Abdel Rahman Okfat Tashaab                                                                                                                                               |
| ind-indonesianislam  | Indonesian           | Indonesian Islamic Affairs Ministry                                                                                                                                                |
| ind-jalaladdinalmah  | Indonesian           | Jalal Ad Din Al Mahalli And Jalal Ad Din As Suyuti                                                                                                                                 |
| ind-kingfahdcomplex  | Indonesian           | King Fahd Complex                                                                                                                                                                  |
| ind-muhammadquraish  | Indonesian           | Muhammad Quraish Shihab Et Al.                                                                                                                                                     |
| ind-thesabiqcompany  | Indonesian           | The Sabiq Company                                                                                                                                                                  |
| ind-unknown          | Indonesian           | Unknown                                                                                                                                                                            |
| ilp-abdulazizgroaal  | Iranun               | Abdul Aziz Gro Aalem Saromintang                                                                                                                                                   |
| jpn-ryoichimita      | Japanese             | Ryoichi Mita                                                                                                                                                                       |
| jav-unknown          | Javanese             | Unknown                                                                                                                                                                            |
| kan-abdussalamputhi  | Kannada              | Abdussalam Puthige                                                                                                                                                                 |
| kaz-khalifahaltai    | Kazakh               | Khalifah Altai                                                                                                                                                                     |
| kaz-khalifahaltaich  | Kazakh               | Khalifah Altai Charity Foundation                                                                                                                                                  |
| knx-unknown          | Kendayan             | Unknown                                                                                                                                                                            |
| khm-cambodianmuslim  | Khmer                | Cambodian Muslim Community Development                                                                                                                                             |
| kin-rmcrwanda        | Kinyarwanda          | R. M. C. Rwanda                                                                                                                                                                    |
| kin-rwandamuslimsas  | Kinyarwanda          | Rwanda Muslims Association Team                                                                                                                                                    |
| kir-shamsaldinhakim  | Kirghiz              | Shams Al Din Hakimov                                                                                                                                                               |
| kor-hamidchoi        | Korean               | Hamid Choi                                                                                                                                                                         |
| kor-unknown          | Korean               | Unknown                                                                                                                                                                            |
| kur-burhanmuhammada  | Kurdish              | Burhan Muhammad Amin                                                                                                                                                               |
| kur-muhammadsalehba  | Kurdish              | Muhammad Saleh Bamoki                                                                                                                                                              |
| kmr-unknown          | Kurmanji             | Unknown                                                                                                                                                                            |
| lat-hadiabdollahian  | Latin                | Hadi Abdollahian                                                                                                                                                                   |
| lin-zakariyamuhamme  | Lingala              | Zakariya Muhammed Balingongo                                                                                                                                                       |
| luy-mohammadramadha  | Luyia                | Mohammad Ramadhan Sebwa, Ramadhan Hajj Ndeka, Ismail Were, Musa Murasi Salim Kukuya, Yusuf Shiundu Malala, Yahya Wafula Ojwang, Haroon Albert Msah                                 |
| mkd-macedonianschol  | Macedonian           | Macedonian Scholars                                                                                                                                                                |
| mkd-sheikhhassangil  | Macedonian           | Sheikh Hassan Gilo                                                                                                                                                                 |
| msa-abdullahmuhamma  | Malay                | Abdullah Muhammad Basmeih                                                                                                                                                          |
| mal-abdulhameedmada  | Malayalam            | Abdul Hameed Madani And Kunhi Mohammed                                                                                                                                             |
| mal-cheriyamundamab  | Malayalam            | Cheriyamundam Abdul Hameed And Kunhi Mohammed Parappoor                                                                                                                            |
| mal-muhammadkarakun  | Malayalam            | Muhammad Karakunnu And Vanidas Elayavoor                                                                                                                                           |
| mlt-martinrzammitmu  | Maltese              | Martin R. Zammit, Muhammad El Sadi                                                                                                                                                 |
| mrw-guroalimsaroman  | Maranao              | Guro Alim Saromantang                                                                                                                                                              |
| mar-muhammadshafiia  | Marathi              | Muhammad Shafi I Ansari                                                                                                                                                            |
| nep-ahlalhadithcent  | Nepali               | Ahl Al Hadith Central Society Of Nepal                                                                                                                                             |
| nor-einarberg        | Norwegian            | Einar Berg                                                                                                                                                                         |
| orm-ghaliapapurapag  | Oromo                | Ghali Apapur Apaghuna                                                                                                                                                              |
| pan-drmuhamadhabibb  | Panjabi              | Dr. Muhamad Habib, Bhai Harpreet Singh, Maulana Wahiduddin Khan                                                                                                                    |
| fas-abdolmohammaday  | Persian              | Abdolmohammad Ayati                                                                                                                                                                |
| fas-abolfazlbahramp  | Persian              | Abolfazl Bahrampour                                                                                                                                                                |
| fas-bahaoddinkhorra  | Persian              | Baha Oddin Khorramshahi                                                                                                                                                            |
| fas-drhussientagi    | Persian              | Dr. Hussien Tagi                                                                                                                                                                   |
| fas-hussainansarian  | Persian              | Hussain Ansarian                                                                                                                                                                   |
| fas-islamhousecompe  | Persian              | Islamhouse.com Persian Team                                                                                                                                                        |
| fas-mahdielahighoms  | Persian              | Mahdi Elahi Ghomshei                                                                                                                                                               |
| fas-mohammadkazemmo  | Persian              | Mohammad Kazem Moezzi                                                                                                                                                              |
| fas-mohammadmahdifo  | Persian              | Mohammad Mahdi Fooladvand                                                                                                                                                          |
| fas-mohammadsadeqit  | Persian              | Mohammad Sadeqi Tehrani                                                                                                                                                            |
| fas-mohsengharaati   | Persian              | Mohsen Gharaati                                                                                                                                                                    |
| fas-mostafakhorramd  | Persian              | Mostafa Khorramdel                                                                                                                                                                 |
| fas-nasermakaremshi  | Persian              | Naser Makarem Shirazi                                                                                                                                                              |
| fas-sayyedjalaloddi  | Persian              | Sayyed Jalaloddin Mojtabavi                                                                                                                                                        |
| fas-unknown          | Persian              | Unknown                                                                                                                                                                            |
| pol-jozefabielawski  | Polish               | Jozefa Bielawskiego                                                                                                                                                                |
| por-helminasr        | Portuguese           | Helmi Nasr                                                                                                                                                                         |
| pus-abdulwalikhan    | Pushto               | Abdulwali Khan                                                                                                                                                                     |
| pus-zakariaabulsala  | Pushto               | Zakaria Abulsalam                                                                                                                                                                  |
| ron-georgegrigore    | Romanian             | George Grigore                                                                                                                                                                     |
| ron-hadiabdollahian  | Romanian             | Hadi Abdollahian                                                                                                                                                                   |
| ron-unknown          | Romanian             | Unknown                                                                                                                                                                            |
| run-sheikhamissirad  | Rundi                | Sheikh Amissi Radjabu Ntamba                                                                                                                                                       |
| rus-abuadel          | Russian              | Abu Adel                                                                                                                                                                           |
| rus-elmirkuliev      | Russian              | Elmir Kuliev                                                                                                                                                                       |
| rus-gordysemyonovic  | Russian              | Gordy Semyonovich Sablukov                                                                                                                                                         |
| rus-ignatyyulianovi  | Russian              | Ignaty Yulianovich Krachkovsky                                                                                                                                                     |
| rus-magomednuriosma  | Russian              | Magomed Nuri Osmanovich Osmanov                                                                                                                                                    |
| rus-ministryofawqaf  | Russian              | Ministry Of Awqaf, Egypt                                                                                                                                                           |
| rus-vporokhova       | Russian              | V. Porokhova                                                                                                                                                                       |
| srp-rowwadtranslati  | Serbian              | Rowwad Translation Center Islamhouse                                                                                                                                               |
| sna-abdullahjmadini  | Shona                | Abdullah J. M. Adini And Students                                                                                                                                                  |
| snd-tajmehmoodamrot  | Sindhi               | Taj Mehmood Amroti                                                                                                                                                                 |
| sin-naseemismailand  | Sinhala              | Naseem Ismail And Masoor Maulana, Kaleel                                                                                                                                           |
| sin-wwwislamhouseco  | Sinhala              | Www.islamhouse.com                                                                                                                                                                 |
| slk-hadiabdollahian  | Slovak               | Hadi Abdollahian                                                                                                                                                                   |
| som-abdullahhasanja  | Somali               | Abdullah Hasan Jacob                                                                                                                                                               |
| som-mahmudmuhammada  | Somali               | Mahmud Muhammad Abduh                                                                                                                                                              |
| som-shaykhmahmoodmu  | Somali               | Shaykh Mahmood Muhammad Abdu                                                                                                                                                       |
| sot-sheikheliaskeke  | Sotho                | Sheikh Elias Keketso Lelia                                                                                                                                                         |
| spa-abdulqadermouhe  | Spanish              | Abdul Qader Mouheddine, Sirhan Ali Sanchez.                                                                                                                                        |
| spa-islamicfoundati  | Spanish              | Islamic Foundation                                                                                                                                                                 |
| spa-islamicfoundati1 | Spanish              | Islamic Foundation                                                                                                                                                                 |
| spa-juliocortes      | Spanish              | Julio Cortes                                                                                                                                                                       |
| spa-muhammadasadabd  | Spanish              | Muhammad Asad Abdurrasak Perez                                                                                                                                                     |
| spa-raulgonzalezbor  | Spanish              | Raul Gonzalez Bornez                                                                                                                                                               |
| swa-abdullahmuhamma  | Swahili              | Abdullah Muhammad Abu Bakr                                                                                                                                                         |
| swa-alimuhsinalbarw  | Swahili              | Ali Muhsin Al Barwani                                                                                                                                                              |
| swe-knutbernstrom    | Swedish              | Knut Bernstrom                                                                                                                                                                     |
| tgk-abdolmohammaday  | Tajik                | Abdolmohammad Ayati                                                                                                                                                                |
| tgk-khojamirov       | Tajik                | Khoja Mirov                                                                                                                                                                        |
| tgk-wwwislamhouseco  | Tajik                | Www.islamhouse.com                                                                                                                                                                 |
| tam-abdulhameedbaqa  | Tamil                | Abdulhameed Baqavi                                                                                                                                                                 |
| tam-janturstfoundat  | Tamil                | Jan Turst Foundation                                                                                                                                                               |
| tat-yakubibnnugman   | Tatar                | Yakub Ibn Nugman                                                                                                                                                                   |
| tel-abdulraheemmoha  | Telugu               | Abdul Raheem Mohammad Moulana                                                                                                                                                      |
| tel-muhammadazizurr  | Telugu               | Muhammad Aziz Ur Rehman                                                                                                                                                            |
| tha-groupfromthesoc  | Thai                 | Group From The Society Of Graduates Of Thai Universities And Institutes                                                                                                            |
| tha-kingfahadquranc  | Thai                 | King Fahad Quran Complex                                                                                                                                                           |
| tur-abdulbakigolpin  | Turkish              | Abdulbaki Golpinarli                                                                                                                                                               |
| tur-ademugur         | Turkish              | Adem Ugur                                                                                                                                                                          |
| tur-alibulac         | Turkish              | Ali Bulac                                                                                                                                                                          |
| tur-alifikriyavuz    | Turkish              | Ali Fikri Yavuz                                                                                                                                                                    |
| tur-celalyldrm       | Turkish              | Celal Y Ld R M                                                                                                                                                                     |
| tur-diyanetisleri    | Turkish              | Diyanet Isleri                                                                                                                                                                     |
| tur-diyanetisleri1   | Turkish              | Diyanet Isleri                                                                                                                                                                     |
| tur-diyanetvakfi     | Turkish              | Diyanet Vakfi                                                                                                                                                                      |
| tur-edipyuksel       | Turkish              | Edip Yuksel                                                                                                                                                                        |
| tur-elmalilihamdiya  | Turkish              | Elmalili Hamdi Yazir                                                                                                                                                               |
| tur-elmallsadelesti  | Turkish              | Elmal L Sadelestirilmis                                                                                                                                                            |
| tur-elmallsadelesti1 | Turkish              | Elmal L Sadelestirilmis                                                                                                                                                            |
| tur-fizilalilkuran   | Turkish              | Fizilal Il Kuran                                                                                                                                                                   |
| tur-gultekinonan     | Turkish              | Gultekin Onan                                                                                                                                                                      |
| tur-hasanbasricanta  | Turkish              | Hasan Basri Cantay                                                                                                                                                                 |
| tur-ibnikesir        | Turkish              | Ibni Kesir                                                                                                                                                                         |
| tur-iskenderalimihr  | Turkish              | Iskender Ali Mihr                                                                                                                                                                  |
| tur-muhammedesed     | Turkish              | Muhammed Esed                                                                                                                                                                      |
| tur-muhammetabay     | Turkish              | Muhammet Abay                                                                                                                                                                      |
| tur-muslimshahin     | Turkish              | Muslim Shahin                                                                                                                                                                      |
| tur-sabanpiris       | Turkish              | Saban Piris                                                                                                                                                                        |
| tur-shabanbritch     | Turkish              | Shaban Britch                                                                                                                                                                      |
| tur-suatyildirim     | Turkish              | Suat Yildirim                                                                                                                                                                      |
| tur-suleymanates     | Turkish              | Suleyman Ates                                                                                                                                                                      |
| tur-tefhimulkuran    | Turkish              | Tefhim Ul Kuran                                                                                                                                                                    |
| tur-wwwislamhouseco  | Turkish              | Www.islamhouse.com                                                                                                                                                                 |
| tur-yasarnuriozturk  | Turkish              | Yasar Nuri Ozturk                                                                                                                                                                  |
| tur-yasarnuriozturk1 | Turkish              | Yasar Nuri Ozturk                                                                                                                                                                  |
| tur-ynozturk         | Turkish              | Y. N. Ozturk                                                                                                                                                                       |
| twi-sheikhharounism  | Twi                  | Sheikh Haroun Ismaeel                                                                                                                                                              |
| uig-muhammadsaleh    | Uighur               | Muhammad Saleh                                                                                                                                                                     |
| uig-shaykhmuhammads  | Uighur               | Shaykh Muhammad Saleh                                                                                                                                                              |
| ukr-drmikhailoyaqub  | Ukrainian            | Dr. Mikhailo Yaqubovic                                                                                                                                                             |
| ukr-hadiabdollahian  | Ukrainian            | Hadi Abdollahian                                                                                                                                                                   |
| ukr-mykhayloyakubov  | Ukrainian            | Mykhaylo Yakubovych                                                                                                                                                                |
| ukr-yakubovych       | Ukrainian            | Yakubovych                                                                                                                                                                         |
| urd-abulaalamaududi  | Urdu                 | Abul A Ala Maududi                                                                                                                                                                 |
| urd-ahmedali         | Urdu                 | Ahmed Ali                                                                                                                                                                          |
| urd-fatehmuhammadja  | Urdu                 | Fateh Muhammad Jalandhry                                                                                                                                                           |
| urd-mahmoodulhassan  | Urdu                 | Mahmood Ul Hassan                                                                                                                                                                  |
| urd-muhammadhussain  | Urdu                 | Muhammad Hussain Najafi                                                                                                                                                            |
| urd-muhammadjunagar  | Urdu                 | Muhammad Junagarhi                                                                                                                                                                 |
| urd-muhammadkaramsh  | Urdu                 | Muhammad Karam Shah Al Azhari                                                                                                                                                      |
| urd-muhammadtahirul  | Urdu                 | Muhammad Tahir Ul Qadri                                                                                                                                                            |
| urd-muhammadtaqiusm  | Urdu                 | Muhammad Taqi Usmani                                                                                                                                                               |
| urd-syedzeeshanhaid  | Urdu                 | Syed Zeeshan Haider Jawadi                                                                                                                                                         |
| uzb-alaaudeenmansou  | Uzbek                | Alaaudeen Mansour                                                                                                                                                                  |
| uzb-alauddinmansour  | Uzbek                | Alauddin Mansour                                                                                                                                                                   |
| uzb-muhammadsodikmu  | Uzbek                | Muhammad Sodik Muhammad Yusuf                                                                                                                                                      |
| vie-hassanabdulkari  | Vietnamese           | Hassan Abdulkarim                                                                                                                                                                  |
| vie-rowwadtranslati  | Vietnamese           | Rowwad Translation Center                                                                                                                                                          |
| xho-imaamismaaeelng  | Xhosa                | Imaam Ismaaeel Ngqoyiyana                                                                                                                                                          |
| yuw-muhammadbinabdu  | Yau                  | Muhammad Bin Abdul Hamid Silika                                                                                                                                                    |
| yor-shaykhaburahima  | Yoruba               | Shaykh Abu Rahimah Mikael Aykyuni                                                                                                                                                  |
| zul-iqembulezifundi  | Zulu                 | Iqembu Lezifundiswa, Mussa Muhammad Telela , Uthman Mfanafuthi Msomi, Moulana Abdur Rahman Chilipa, Haji Ibrahim Mondli Japhet Mthembu, Moulana Imran Ngcobo, Moulana Eshaaq Osman |
