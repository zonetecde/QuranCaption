import { globalState } from '$lib/runes/globalState.svelte';
import { ProjectService } from '$lib/services/project/ProjectService';
import type { ProjectType } from '$lib/classes/project/projectType';
import toast from 'svelte-5-french-toast';
import LL from '$lib/i18n/i18n-svelte';
import { get } from 'svelte/store';

const PROJECT_TYPE_RULES: Array<{ projectType: ProjectType; keywords: string[] }> = [
	{
		projectType: 'Taraweeh',
		keywords: [
			'taraweeh',
			'tarawih',
			'taraweh',
			'taraweh',
			'taraouih',
			'tarawihh',
			'traweeh',
			'تراويح',
			'التراويح'
		]
	},
	{
		projectType: 'Prayer',
		keywords: [
			'prayer',
			'salat',
			'salah',
			'salatul',
			'qiyam',
			'qiyam al layl',
			'qiyamul layl',
			'qiyaam',
			'tahajjud',
			'maghreb',
			'isha',
			'fajr',
			'sobh',
			'witr',
			'قيام',
			'قيام الليل',
			'صلاة',
			'صلات',
			'تهجد',
			'وتر'
		]
	},
	{
		projectType: 'Studio',
		keywords: [
			'studio',
			'recording',
			'recorded',
			'record',
			'recitation',
			'juzz',
			'juz',
			'hizb',
			'surah',
			'sura',
			'studio session',
			'تسجيل',
			'استوديو',
			'تلاوة'
		]
	},
	{
		projectType: 'Rare recitation',
		keywords: ['rare', 'unknown', 'rare recitation', 'unknown recitation', 'نادر', 'مجهول']
	},
	{
		projectType: 'Old recordings',
		keywords: [
			'old',
			'young',
			'90s',
			'90 s',
			'mythic',
			'archive',
			'archival',
			'vintage',
			'ancien',
			'old recording',
			'old rec',
			'shabb',
			'شاب',
			'صغير',
			'قديم',
			'تسعينات'
		]
	}
];

function normalizeProjectTitle(value: string): string {
	return value
		.normalize('NFKD')
		.replace(/[\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.replace(/[_-]+/g, ' ')
		.replace(/[^\p{L}\p{N}\s]/gu, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

function inferProjectTypeFromTitle(title: string): ProjectType {
	const normalizedTitle = normalizeProjectTitle(title);

	for (const rule of PROJECT_TYPE_RULES) {
		if (rule.keywords.some((keyword) => normalizedTitle.includes(normalizeProjectTitle(keyword)))) {
			return rule.projectType;
		}
	}

	return 'Others';
}

export default class ProjectOrganizer {
	/**
	 * Applies a first-pass classification to existing projects from their title only.
	 * Priority order:
	 * Taraweeh > Prayer > Studio > Rare recitation > Old recordings > Others
	 */
	static async organizeExistingProjectsIntoSubCategories() {
		const projectsToUpdate = globalState.userProjectsDetails.filter((project) => {
			const inferredProjectType = inferProjectTypeFromTitle(project.name);
			return project.projectType !== inferredProjectType;
		});

		for (const project of projectsToUpdate) {
			project.projectType = inferProjectTypeFromTitle(project.name);
			await ProjectService.saveDetail(project, false); // On ne met pas à jour le updatedAt pour pas remonter tous les projets dans "Recently Updated"
		}

		toast.success(get(LL).settings.projectsOrganized());
	}
}
