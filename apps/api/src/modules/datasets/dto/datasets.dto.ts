import {Type} from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export enum DatasetKindDto {
  VECTOR = 'VECTOR',
  RASTER = 'RASTER',
  POINT_CLOUD = 'POINT_CLOUD',
  TABULAR = 'TABULAR',
  SCRIPT = 'SCRIPT',
  PROJECT_FILE = 'PROJECT_FILE',
}
export enum DatasetFormatDto {
  SHAPEFILE = 'SHAPEFILE',
  GEOJSON = 'GEOJSON',
  GEOPACKAGE = 'GEOPACKAGE',
  KML = 'KML',
  GEOTIFF = 'GEOTIFF',
  DEM = 'DEM',
  LAS = 'LAS',
  CSV = 'CSV',
  MAPINFO_TAB = 'MAPINFO_TAB',
  QGIS_PROJECT = 'QGIS_PROJECT',
  ARCGIS_PROJECT = 'ARCGIS_PROJECT',
  GEE_SCRIPT = 'GEE_SCRIPT',
  PYTHON_SCRIPT = 'PYTHON_SCRIPT',
  ARCPY_SCRIPT = 'ARCPY_SCRIPT',
  NOTEBOOK = 'NOTEBOOK',
  OTHER = 'OTHER',
}

export class CreateUploadDto {
  @IsString() @IsNotEmpty() title!: string;
  @IsOptional() @IsString() description?: string;
  @IsEnum(DatasetKindDto) kind!: DatasetKindDto;
  @IsEnum(DatasetFormatDto) format!: DatasetFormatDto;
  @IsString() @IsNotEmpty() fileName!: string;
  @IsInt() @Min(1) fileSizeBytes!: number;
  @IsOptional() @IsString() contentType?: string;
  @IsOptional() @IsString() source?: string;
  @IsOptional() @IsString() license?: string;
  @IsOptional() @IsBoolean() isPublic?: boolean;
  @IsOptional() @IsBoolean() citationRequired?: boolean;
}

export class CompleteUploadDto {
  @IsString() @IsNotEmpty() checksumSha256?: string;
}

export class DownloadDto {
  @IsOptional() @IsEnum(DatasetFormatDto) format?: DatasetFormatDto;
  @IsOptional() @IsBoolean() licenseAck?: boolean;
}

export class DatasetQueryDto {
  @IsOptional() @IsEnum(DatasetKindDto) kind?: DatasetKindDto;
  @IsOptional() @IsEnum(DatasetFormatDto) format?: DatasetFormatDto;
  @IsOptional() @IsString() courseId?: string;
  @IsOptional() @Type(() => Number) @IsInt() epsg?: number;
  @IsOptional() @IsString() q?: string;
  /** bbox as "minLng,minLat,maxLng,maxLat" (EPSG:4326). */
  @IsOptional() @IsString() bbox?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) limit?: number;
}
