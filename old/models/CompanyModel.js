import e from "express"



export default class CompanyModel {
  constructor({id,name,isMaster,subdomain,createdAt,updatedAt, department_count}) {
    this.id = id
    this.name = name
    this.isMaster = isMaster
    this.subdomain = subdomain
    this.createdAt = createdAt
    this.updatedAt = updatedAt

    if(department_count !== undefined) {
      this.department_count = department_count
    }
  }

  publicData() {
    const result = {
      id: this.id,
      name: this.name,
      isMaster: this.isMaster,
      subdomain: this.subdomain,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    }

    if(this.department_count !== undefined) {
      result.department_count = this.department_count
    }

    return result
  }


}







export class DepartmentModel{

  constructor({id,company_id,name,createdAt,updatedAt, client_count, company}) {
    this.id = id
    this.company_id = company_id
    this.name = name
    this.createdAt = createdAt
    this.updatedAt = updatedAt

    if(client_count !== undefined) {
      this.client_count = client_count
    }

    if(company && company instanceof CompanyModel) {
      this.company = company
    }
  }

  publicData() {
    const result = {
      id: this.id,
      company_id: this.company_id,
      name: this.name,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    }

    if(this.client_count !== undefined) {
      result.client_count = this.client_count
    }
    
    if(this.company && this.company instanceof CompanyModel) {
      result.company = this.company.publicData()
    }

    return result
  }
}





export class ClientModel{
  constructor({id,department_id,name,email,phone,department,company,createdAt,updatedAt}) {
    this.id = id
    this.department_id = department_id
    this.name = name
    this.createdAt = createdAt
    this.updatedAt = updatedAt
    this.email = email
    this.phone = phone
    if(department && department instanceof DepartmentModel) {
      this.department = department
    }
    if(company && company instanceof CompanyModel) {
      this.company = company
    }
  }

  publicData() {
    const result = {
      id: this.id,
      department_id: this.department_id,
      name: this.name,
      email: this.email,
      phone: this.phone,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    }

    if(this.department && this.department instanceof DepartmentModel) {
      result.department = this.department.publicData()
    }

    if(this.company && this.company instanceof CompanyModel) {
      result.company = this.company.publicData()
    }

    return result 
  }
}