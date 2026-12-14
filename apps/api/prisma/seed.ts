/**
 * Seeds RBAC (roles + permissions + mappings) and a bootstrap SUPER_ADMIN.
 * Idempotent — safe to run repeatedly. Run: pnpm --filter @geonova/api db:seed
 */
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';

const prisma = new PrismaClient();

const ROLES: Array<{ code: string; name: string; description: string }> = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', description: 'Full platform control' },
  { code: 'ADMIN', name: 'Admin', description: 'Operations, moderation, catalog' },
  { code: 'INSTRUCTOR', name: 'Instructor', description: 'Authors and grades courses' },
  { code: 'STUDENT', name: 'Student', description: 'Learner' },
  { code: 'CORPORATE_ADMIN', name: 'Corporate Admin', description: 'Manages org seats' },
  { code: 'EMPLOYER', name: 'Employer', description: 'Placement portal access' },
];

// domain:action
const PERMISSIONS: string[] = [
  'course:create', 'course:update', 'course:publish', 'course:delete',
  'lesson:manage', 'dataset:upload', 'dataset:manage',
  'assignment:grade', 'exam:create', 'exam:grade',
  'certificate:issue', 'certificate:revoke',
  'payment:refund', 'coupon:manage',
  'user:manage', 'role:assign', 'org:manage',
  'analytics:view', 'audit:view', 'featureflag:manage',
  'live:manage', 'community:moderate', 'placement:manage',
];

const ROLE_PERMS: Record<string, string[]> = {
  SUPER_ADMIN: PERMISSIONS, // everything
  ADMIN: [
    'course:publish', 'course:update', 'dataset:manage', 'coupon:manage',
    'payment:refund', 'user:manage', 'analytics:view', 'audit:view',
    'featureflag:manage', 'community:moderate', 'certificate:revoke', 'org:manage',
  ],
  INSTRUCTOR: [
    'course:create', 'course:update', 'lesson:manage', 'dataset:upload',
    'assignment:grade', 'exam:create', 'exam:grade', 'live:manage',
  ],
  CORPORATE_ADMIN: ['org:manage', 'analytics:view'],
  EMPLOYER: ['placement:manage'],
  STUDENT: [],
};

const CATEGORIES = [
  ['qgis', 'QGIS'],
  ['arcgis-pro', 'ArcGIS Pro'],
  ['google-earth-engine', 'Google Earth Engine'],
  ['python-for-gis', 'Python for GIS'],
  ['remote-sensing', 'Remote Sensing'],
  ['postgis', 'PostGIS & Spatial SQL'],
  ['web-gis', 'Web GIS'],
  ['cartography', 'Cartography'],
];

async function main() {
  // roles
  for (const r of ROLES) {
    await prisma.role.upsert({
      where: { code: r.code },
      create: r,
      update: { name: r.name, description: r.description },
    });
  }
  // permissions
  for (const code of PERMISSIONS) {
    await prisma.permission.upsert({
      where: { code },
      create: { code, domain: code.split(':')[0] },
      update: {},
    });
  }
  // mappings
  for (const [roleCode, perms] of Object.entries(ROLE_PERMS)) {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
    for (const p of perms) {
      const perm = await prisma.permission.findUniqueOrThrow({ where: { code: p } });
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        create: { roleId: role.id, permissionId: perm.id },
        update: {},
      });
    }
  }

  // categories
  for (let i = 0; i < CATEGORIES.length; i++) {
    const [slug, name] = CATEGORIES[i];
    await prisma.$executeRaw`
      INSERT INTO lms.categories (slug, name, sort_order)
      VALUES (${slug}, ${name}, ${i})
      ON CONFLICT (slug) DO NOTHING`;
  }

  // bootstrap super admin
  const adminEmail = process.env.SEED_ADMIN_EMAIL ?? 'geonovaanalytics@gmail.com';
  const adminPass = process.env.SEED_ADMIN_PASSWORD ;
  const existing = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!existing) {
    if (!adminPass || adminPass.length < 16) throw new Error('Set SEED_ADMIN_PASSWORD (16+ characters)');
    const user = await prisma.user.create({
      data: {
        email: adminEmail,
        passwordHash: await argon2.hash(adminPass, { type: argon2.argon2id }),
        fullName: 'GeoNova Super Admin',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });
    const superRole = await prisma.role.findUniqueOrThrow({
      where: { code: 'SUPER_ADMIN' },
    });
    await prisma.userRole.create({
      data: { userId: user.id, roleId: superRole.id },
    });
    console.log(`Seeded SUPER_ADMIN ${adminEmail}`);
  }

  // ---- demo instructor + one published course (idempotent) ----
  const instructorEmail = 'prof.iyer@geonova.in';
  let instructor = await prisma.user.findUnique({ where: { email: instructorEmail } });
  if (!instructor) {
    instructor = await prisma.user.create({
      data: {
        email: instructorEmail,
        passwordHash: await argon2.hash(require("node:crypto").randomUUID(), { type: argon2.argon2id }),
        fullName: 'Prof. Iyer',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });
    const instRole = await prisma.role.findUniqueOrThrow({ where: { code: 'INSTRUCTOR' } });
    await prisma.userRole.create({ data: { userId: instructor.id, roleId: instRole.id } });
  }

  const existingCourse = await prisma.course.findUnique({ where: { slug: 'qgis-mastery' } });
  if (!existingCourse) {
    const qgisCat = await prisma.category.findUnique({ where: { slug: 'qgis' } });
    const course = await prisma.course.create({
      data: {
        slug: 'qgis-mastery',
        title: 'QGIS Mastery',
        subtitle: 'From zero to production GIS with QGIS 3.34',
        description: 'Hands-on QGIS with real Indian datasets, geoprocessing, and cartography.',
        categoryId: qgisCat?.id,
        ownerId: instructor.id,
        level: 'BEGINNER',
        mode: 'SELF_PACED',
        priceAmount: BigInt(149900), // ₹1,499
        mrpAmount: BigInt(299900),
        outcomes: ['Digitize & edit vector data', 'Run geoprocessing', 'Design print maps'],
        softwareRequired: ['QGIS 3.34'],
        status: process.env.NODE_ENV === 'production' ? 'DRAFT' : 'PUBLISHED',
        publishedAt: process.env.NODE_ENV === 'production' ? null : new Date(),
        enrollmentCount: 0,
      },
    });
    const mod = await prisma.module.create({
      data: { courseId: course.id, title: 'Getting Started', sortOrder: 0 },
    });
    await prisma.lesson.create({
      data: {
        moduleId: mod.id,
        courseId: course.id,
        title: 'Welcome & installing QGIS',
        type: 'ARTICLE', contentMd: 'Install QGIS from qgis.org. Start a project, save it as Kerala.qgz, then use the Browser panel to add a local vector layer. Open Layer Properties → Information and record the source CRS, feature count and extent. Save a copy as GeoPackage before editing. Compare its feature count to the original.',
        isPreview: true,
        sortOrder: 0,
        durationSec: 480,
      },
    });
    await prisma.course.update({
      where: { id: course.id },
      data: { lessonCount: 1, durationMinutes: 8 },
    });
    console.log('Seeded demo course qgis-mastery');
  }

  // ---- free intro course (free-tier enrollment path) ----
  const freeExists = await prisma.course.findUnique({ where: { slug: 'intro-to-gis' } });
  if (!freeExists && instructor) {
    const rsCat = await prisma.category.findUnique({ where: { slug: 'remote-sensing' } });
    const course = await prisma.course.create({
      data: {
        slug: 'intro-to-gis',
        title: 'Introduction to GIS (Free)',
        subtitle: 'A free primer on geospatial concepts',
        categoryId: rsCat?.id,
        ownerId: instructor.id,
        level: 'BEGINNER',
        priceAmount: BigInt(0),
        status: 'PUBLISHED',
        publishedAt: new Date(),
        minProgressPct: 90,
      },
    });
    const mod = await prisma.module.create({
      data: { courseId: course.id, title: 'Foundations', sortOrder: 0 },
    });
    await prisma.lesson.createMany({
      data: [
        { moduleId: mod.id, courseId: course.id, title: 'What is GIS?', type: 'ARTICLE', sortOrder: 0, durationSec: 300, contentMd: 'A geographic information system links location to attributes. A bus stop can be a point with a name, a route a line with a number, and a district a polygon with a population. Each row describes one feature.\n\nPractice in QGIS\nCreate a CSV with the header name,longitude,latitude and two rows, Park,77.5946,12.9716 and Office,77.6046,12.9816. Choose Add Delimited Text Layer, set X to longitude and Y to latitude, then select EPSG:4326. Open the attribute table and select Park. Verify that exactly one point is highlighted.\n\nCheck your understanding\nWhich geometry would you use to measure the area of the park? A polygon records the boundary. A point only records a location.' },
        { moduleId: mod.id, courseId: course.id, title: 'Coordinate systems', type: 'ARTICLE', sortOrder: 1, durationSec: 240, contentMd: 'A coordinate reference system tells GIS software how numbers correspond to places. EPSG:4326 uses angular coordinates. For the Bengaluru points from the previous lesson, export the layer as a GeoPackage using WGS 84 / UTM zone 43N (EPSG:32643). The new coordinates are in metres.\n\nIn QGIS, buffer the projected points by 500 metres. The two circles should remain separate. Compare the original and projected layers in the same project. The points should coincide because QGIS transforms them for display.\n\nAssigning a CRS only changes the interpretation of existing numbers. Reprojecting recalculates the coordinates. Use Export → Save Features As to reproject.' },
      ],
    });
    await prisma.course.update({
      where: { id: course.id },
      data: { lessonCount: 2, durationMinutes: 9 },
    });
    console.log('Seeded free course intro-to-gis');
  }

  // ---- sample coupon ----
  const couponExists = await prisma.coupon.findUnique({ where: { code: 'MONSOON30' } });
  if (!couponExists && process.env.NODE_ENV !== 'production') {
    await prisma.coupon.create({
      data: {
        code: 'MONSOON30',
        type: 'PERCENT',
        value: 30,
        maxDiscount: BigInt(200000), // cap ₹2,000
        usageLimit: 500,
        perUserLimit: 1,
        applicableCourseIds: [],
        isActive: true,
      },
    });
    console.log('Seeded coupon MONSOON30');
  }

  // ---- demo GIS assignment with an auto-grade config (Phase 7/8) ----
  const qgis = await prisma.course.findUnique({ where: { slug: 'qgis-mastery' } });
  if (qgis) {
    const existingAsmt = await prisma.assignment.findFirst({
      where: { courseId: qgis.id, title: 'Dissolve LSGs to district level' },
    });
    if (!existingAsmt) {
      await prisma.assignment.create({
        data: {
          courseId: qgis.id,
          title: 'Dissolve LSGs to district level',
          instructionsMd:
            'Dissolve the Kerala LSG boundaries to district level and compute geodesic area. Upload the output as GeoPackage/GeoJSON (EPSG:4326) plus a map PNG and your script.',
          maxScore: 60,
          requiredFiles: [
            { role: 'OUTPUT_VECTOR', formats: ['GEOPACKAGE', 'GEOJSON'], required: true },
            { role: 'MAP_IMAGE', formats: ['PNG'], required: true },
            { role: 'SCRIPT', formats: ['PYTHON_SCRIPT'], required: false },
          ],
          autogradeConfig: {
            checks: [
              { type: 'CRS', expect: 4326, weight: 5 },
              { type: 'GEOMETRY_VALID', weight: 10 },
              { type: 'FEATURE_COUNT', expect: 14, tolerance: 0, weight: 5 },
              { type: 'ATTRIBUTE_SCHEMA', required: ['district', 'area_sqkm'], weight: 5 },
              { type: 'AREA_TOLERANCE', field: 'area_sqkm', pct: 1.0, weight: 10 },
              // IOU is added once an answer-key dataset is uploaded and linked.
            ],
          },
          rubric: [
            { criterion: 'Cartography', max: 10 },
            { criterion: 'Report clarity', max: 5 },
          ],
        },
      });
      console.log('Seeded demo GIS assignment');
    }
  }

  console.log('Seed complete.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
