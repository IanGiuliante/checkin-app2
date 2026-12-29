export interface StorageRepo {
  uploadEmployeePhoto(
    companyId: string,
    employeeId: string,
    blob: Blob
  ): Promise<string>;
  uploadPunchPhoto(
    companyId: string,
    punchId: string,
    blob: Blob
  ): Promise<string>;
  resolvePhotoUrl(
    companyId: string,
    photoUrl?: string | null
  ): Promise<string | null>;
}
